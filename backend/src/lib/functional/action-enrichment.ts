import { addActionEntity, type ActionScope } from './action-scope.js';
import { runWithTelemetryContext, type TelemetryContext } from '../telemetry-context.js';

/**
 * TAP-209 — completa a ação, depois da resposta, com o que o suporte procura:
 *
 *  - `empresa.name`: nome da empresa (cache em memória);
 *  - `app.entity.comanda` a partir do pedido, quando a ação só conhece o pedido;
 *  - `app.entity.caixa_sessao` em toda ação de comanda:
 *      1. sessão em que a venda foi realizada (`sessaoCaixaRealizacaoId`), se já existe;
 *      2. senão, o caixa aberto agora no ponto de venda da comanda;
 *      3. senão, o caixa que estava aberto quando a comanda foi criada;
 *  - `app.entity.cliente`, `app.cliente.nome` e `app.cliente.telefone` do cliente
 *    da comanda (ou do cliente que a ação tocou). Visíveis por decisão de produto.
 *
 * As consultas rodam fora da ação (não entram no SQL dela), com timeout e fail-open.
 */

export type ComandaRefs = { sessoes: string[]; clientes: string[] };
export type ClienteLabel = { id: string; nome: string; telefone?: string | null };

export type EnrichmentLookup = {
  empresaNome(cervejariaId: string): Promise<string | undefined>;
  comandasDosPedidos(pedidoIds: string[]): Promise<string[]>;
  /** Sessão de caixa e cliente das comandas. */
  daComanda(comandaIds: string[]): Promise<ComandaRefs>;
  clientes(clienteIds: string[]): Promise<ClienteLabel[]>;
};

const MAX_IDS = 5;
const TIMEOUT_MS = 1000;
const EMPRESA_TTL_MS = 5 * 60_000;
const empresaCache = new Map<string, { nome: string; expiresAt: number }>();

export const prismaEnrichmentLookup: EnrichmentLookup = {
  async empresaNome(cervejariaId) {
    const cached = empresaCache.get(cervejariaId);
    if (cached && cached.expiresAt > Date.now()) return cached.nome;
    const { prisma } = await import('../prisma.js');
    const row = await prisma.cervejaria.findUnique({ where: { id: cervejariaId }, select: { nome: true } });
    if (!row) return undefined;
    empresaCache.set(cervejariaId, { nome: row.nome, expiresAt: Date.now() + EMPRESA_TTL_MS });
    return row.nome;
  },
  async comandasDosPedidos(pedidoIds) {
    const { prisma } = await import('../prisma.js');
    const rows = await prisma.pedidoOperacao.findMany({ where: { id: { in: pedidoIds } }, select: { comandaId: true } });
    return rows.map((r) => r.comandaId);
  },
  async daComanda(comandaIds) {
    const { prisma } = await import('../prisma.js');
    const comandas = await prisma.comanda.findMany({
      where: { id: { in: comandaIds } },
      select: { pontoVendaId: true, sessaoCaixaRealizacaoId: true, createdAt: true, clienteId: true },
    });
    const refs: ComandaRefs = { sessoes: [], clientes: [] };
    for (const c of comandas) {
      if (c.clienteId) refs.clientes.push(c.clienteId);
      if (c.sessaoCaixaRealizacaoId) { refs.sessoes.push(c.sessaoCaixaRealizacaoId); continue; }
      if (!c.pontoVendaId) continue;
      const aberta = await prisma.sessaoCaixaOperacao.findFirst({
        where: { pontoVendaId: c.pontoVendaId, status: 'ABERTO' },
        orderBy: { abertoEm: 'desc' },
        select: { id: true },
      });
      const sessao = aberta ?? await prisma.sessaoCaixaOperacao.findFirst({
        where: { pontoVendaId: c.pontoVendaId, abertoEm: { lte: c.createdAt }, OR: [{ fechadoEm: null }, { fechadoEm: { gte: c.createdAt } }] },
        orderBy: { abertoEm: 'desc' },
        select: { id: true },
      });
      if (sessao) refs.sessoes.push(sessao.id);
    }
    return refs;
  },
  async clientes(clienteIds) {
    const { prisma } = await import('../prisma.js');
    return prisma.cliente.findMany({ where: { id: { in: clienteIds } }, select: { id: true, nome: true, telefone: true } });
  },
};

function withTimeout<T>(work: Promise<T>): Promise<T | undefined> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<undefined>((resolve) => { timer = setTimeout(() => resolve(undefined), TIMEOUT_MS); });
  return Promise.race([work, timeout]).finally(() => clearTimeout(timer));
}

async function enrich(ctx: TelemetryContext, scope: ActionScope, lookup: EnrichmentLookup): Promise<void> {
  if (ctx.cervejariaId) {
    const nome = await lookup.empresaNome(ctx.cervejariaId).catch(() => undefined);
    if (nome) scope.labels['empresa.name'] = nome;
  }

  if (!scope.entities.comanda?.length && scope.entities.pedido?.length) {
    for (const id of await lookup.comandasDosPedidos(scope.entities.pedido.slice(0, MAX_IDS))) addActionEntity('comanda', id, scope);
  }

  const comandas = scope.entities.comanda?.slice(0, MAX_IDS);
  if (comandas?.length) {
    const refs = await lookup.daComanda(comandas);
    // A sessão declarada pela própria ação (ex.: assertCaixaAberto) prevalece.
    if (!scope.entities.caixa_sessao?.length) for (const id of refs.sessoes) addActionEntity('caixa_sessao', id, scope);
    for (const id of refs.clientes) addActionEntity('cliente', id, scope);
  }

  const clienteIds = scope.entities.cliente?.slice(0, MAX_IDS);
  if (clienteIds?.length) {
    const clientes = await lookup.clientes(clienteIds);
    const nomes = clientes.map((c) => c.nome).filter(Boolean);
    const telefones = clientes.map((c) => c.telefone).filter((t): t is string => Boolean(t));
    if (nomes.length) scope.labels['app.cliente.nome'] = nomes;
    if (telefones.length) scope.labels['app.cliente.telefone'] = telefones;
  }
}

/** Fail-open: se o banco falhar ou demorar, o documento sai com o que já tem. */
export async function enrichAction(
  ctx: TelemetryContext,
  scope: ActionScope,
  lookup: EnrichmentLookup = prismaEnrichmentLookup,
): Promise<void> {
  const outside: TelemetryContext = { ...ctx, action: undefined };
  try {
    await withTimeout(runWithTelemetryContext(outside, () => enrich(ctx, scope, lookup)));
  } catch {
    // enriquecimento é opcional
  }
}
