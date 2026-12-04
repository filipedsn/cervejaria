import { addActionEntity, type ActionScope } from './action-scope.js';
import { runWithTelemetryContext, type TelemetryContext } from '../telemetry-context.js';

/**
 * TAP-209 — toda ação ligada a uma comanda carrega a sessão de caixa
 * (`app.entity.caixa_sessao`), para o suporte filtrar o turno inteiro.
 *
 * Roda depois da resposta, só quando a ação tocou comanda (ou pedido) e ainda
 * não declarou a sessão. A consulta fica fora da ação: não entra no SQL dela.
 *
 * Qual sessão:
 *  1. a sessão em que a venda foi realizada (`sessaoCaixaRealizacaoId`), se já existe;
 *  2. senão, o caixa aberto agora no ponto de venda da comanda (onde a ação aconteceu);
 *  3. senão, o caixa que estava aberto quando a comanda foi criada.
 */

export type CaixaLookup = {
  comandasDosPedidos(pedidoIds: string[]): Promise<string[]>;
  sessoesDasComandas(comandaIds: string[]): Promise<string[]>;
};

const MAX_IDS = 5;
const TIMEOUT_MS = 1000;

export const prismaCaixaLookup: CaixaLookup = {
  async comandasDosPedidos(pedidoIds) {
    const { prisma } = await import('../prisma.js');
    const rows = await prisma.pedidoOperacao.findMany({ where: { id: { in: pedidoIds } }, select: { comandaId: true } });
    return rows.map((r) => r.comandaId);
  },
  async sessoesDasComandas(comandaIds) {
    const { prisma } = await import('../prisma.js');
    const comandas = await prisma.comanda.findMany({
      where: { id: { in: comandaIds } },
      select: { pontoVendaId: true, sessaoCaixaRealizacaoId: true, createdAt: true },
    });
    const ids: string[] = [];
    for (const c of comandas) {
      if (c.sessaoCaixaRealizacaoId) { ids.push(c.sessaoCaixaRealizacaoId); continue; }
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
      if (sessao) ids.push(sessao.id);
    }
    return ids;
  },
};

function withTimeout<T>(work: Promise<T>): Promise<T | undefined> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<undefined>((resolve) => { timer = setTimeout(() => resolve(undefined), TIMEOUT_MS); });
  return Promise.race([work, timeout]).finally(() => clearTimeout(timer));
}

/** Completa `comanda` (a partir de pedido) e `caixa_sessao` (a partir da comanda). Fail-open. */
export async function addCaixaSessaoEntity(
  ctx: TelemetryContext,
  scope: ActionScope,
  lookup: CaixaLookup = prismaCaixaLookup,
): Promise<void> {
  if (scope.entities.caixa_sessao?.length) return;
  const outside: TelemetryContext = { ...ctx, action: undefined };
  try {
    await withTimeout(runWithTelemetryContext(outside, async () => {
      if (!scope.entities.comanda?.length && scope.entities.pedido?.length) {
        for (const id of await lookup.comandasDosPedidos(scope.entities.pedido.slice(0, MAX_IDS))) addActionEntity('comanda', id, scope);
      }
      const comandas = scope.entities.comanda?.slice(0, MAX_IDS);
      if (!comandas?.length) return;
      for (const id of await lookup.sessoesDasComandas(comandas)) addActionEntity('caixa_sessao', id, scope);
    }));
  } catch {
    // enriquecimento é opcional: o documento sai sem a sessão
  }
}
