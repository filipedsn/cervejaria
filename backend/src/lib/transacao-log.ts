import type { Prisma, TransacaoTipo } from '@prisma/client';
import { prisma } from './prisma.js';
import { csvRow } from './csv.js';
import { emitAuditEvent } from './audit/emit-audit-event.js';
import { describeTransacao } from './audit/describe.js';
import { mergeTransacaoMetadata } from './transacao-payload.js';
import { recordTransacaoMetric } from './business-metrics.js';
import { afterTransactionCommit } from './transaction-telemetry.js';
import { redactObject } from './audit/redact.js';
import { logger } from './logger.js';
import { classifyDbError, prismaErrorCode } from './prisma-observability.js';
import { addActionEntity, trackActionWork } from './functional/action-scope.js';
import { fraseFechamentoCaixa, reais } from './functional/frases-operacao.js';

export type RegistrarTransacaoInput = {
  cervejariaId: string;
  tipo: TransacaoTipo;
  usuarioId?: string | null;
  eventoId?: string | null;
  comandaId?: string | null;
  entidadeTipo?: string | null;
  entidadeId?: string | null;
  metadata?: Record<string, unknown>;
  /** Objeto transacionado (comanda, pedido, caixa…) — vai para metadata.payload no Elastic. */
  payload?: unknown;
};

import { getTelemetryContextOrDefault } from './telemetry-context.js';

async function auditSlugForTransacao(cervejariaId: string): Promise<string | undefined> {
  const ctx = getTelemetryContextOrDefault();
  if (ctx.cervejariaId === cervejariaId && ctx.slug && ctx.slug !== 'system' && ctx.slug !== 'unknown') return ctx.slug;
  try {
    const row = await prisma.cervejaria.findUnique({ where: { id: cervejariaId }, select: { slug: true } });
    return row?.slug ?? 'unknown';
  } catch { return 'unknown'; }
}

/** Tipo de entidade (nome do modelo) → chave curta usada na trilha funcional. */
/** Mesmo nome de entidade do dicionário de dados (app.entity.<tipo>), venha da rota ou da transação. */
const ENTITY_ALIAS: Record<string, string> = {
  agenda: 'agenda', ocorrencia: 'agenda_ocorrencia', conta_receber: 'conta_pendente',
  movimento_caixa: 'caixa_movimento', pedido: 'pedido', configuracao: 'configuracao_operacional',
};

export function entityKey(tipo: string): string {
  const base = tipo.replace(/_?(Operacao|Operacional|Quiosque|operacao)$/, '');
  if (/^SessaoCaixa/.test(base)) return 'caixa_sessao';
  const key = base.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase();
  return ENTITY_ALIAS[key] ?? key;
}

export function registrarTransacao(
  input: RegistrarTransacaoInput,
  tx?: Prisma.TransactionClient,
) {
  // Trilha funcional: a transação pertence à ação corrente, mesmo quando roda depois da resposta.
  addActionEntity('comanda', input.comandaId);
  if (input.entidadeTipo && input.entidadeId) addActionEntity(entityKey(input.entidadeTipo), input.entidadeId);
  return trackActionWork(registrarTransacaoAgora(input, tx));
}

async function registrarTransacaoAgora(
  input: RegistrarTransacaoInput,
  tx?: Prisma.TransactionClient,
) {
  try {
    const db = tx ?? prisma;
    const logClient = (db as { transacaoLog?: { create: typeof prisma.transacaoLog.create } }).transacaoLog;
    if (!logClient?.create) {
      console.warn('[transacao-log] Client Prisma desatualizado — execute prisma generate e reinicie o backend');
      return null;
    }

    const metadata = mergeTransacaoMetadata(input.metadata, input.payload) as Prisma.InputJsonValue;

    const row = await logClient.create({
      data: {
        cervejariaId: input.cervejariaId,
        tipo: input.tipo,
        usuarioId: input.usuarioId ?? null,
        eventoId: input.eventoId ?? null,
        comandaId: input.comandaId ?? null,
        entidadeTipo: input.entidadeTipo ?? null,
        entidadeId: input.entidadeId ?? null,
        metadata,
      },
    });

    const metaObj = metadata as Record<string, unknown>;
    const slug = await auditSlugForTransacao(input.cervejariaId);
    const action =
      metaObj.operacao === 'CAPABILITY_CHANGED'
        ? 'operacao.capacidade_alterada'
        : `transacao.${input.tipo.toLowerCase()}`;
    // Frase semântica antes da redação: redactObject corta árvore profunda com [MAX_DEPTH]
    // e apagaria nome de produto/cliente na mensagem.
    const entityType =
      input.entidadeTipo
      ?? (input.comandaId ? 'comanda' : undefined)
      ?? (input.tipo.startsWith('CASH_REGISTER') ? 'SessaoCaixaOperacao' : undefined);
    const entityId = input.entidadeId ?? input.comandaId ?? undefined;
    emitAuditEvent({
      action,
      message: describeTransacao(input.tipo, metaObj),
      outcome: 'success',
      entityType,
      entityId,
      cervejariaId: input.cervejariaId,
      slug,
      metadata: {
        tipo: input.tipo,
        eventoId: input.eventoId,
        comandaId: input.comandaId,
        ...(redactObject(metaObj) as Record<string, unknown>),
      },
    });

    afterTransactionCommit(() => recordTransacaoMetric(input.tipo, 'success', slug));

    return row;
  } catch (err) {
    const category = classifyDbError(err);
    logger.warn({ event: 'audit.persistence.failed', category, prismaCode: prismaErrorCode(err) }, 'Falha ao persistir auditoria de negócio');
    const failMeta = mergeTransacaoMetadata(input.metadata, input.payload);
    const slug = await auditSlugForTransacao(input.cervejariaId);
    emitAuditEvent({
      action:
        failMeta.operacao === 'CAPABILITY_CHANGED'
          ? 'operacao.capacidade_alterada'
          : `transacao.${input.tipo.toLowerCase()}`,
      message: `${describeTransacao(input.tipo, failMeta)} — falha ao persistir`,
      outcome: 'failure',
      cervejariaId: input.cervejariaId,
      slug,
      metadata: {
        tipo: input.tipo,
        errorCategory: category,
        prismaCode: prismaErrorCode(err),
        ...(redactObject(failMeta) as Record<string, unknown>),
      },
    });
    recordTransacaoMetric(input.tipo, 'failure', slug);
    return null;
  }
}

const PAYMENT_LABELS: Record<string, string> = {
  DINHEIRO: 'Dinheiro',
  PIX: 'PIX',
  CARTAO: 'Cartão',
  CARTAO_DEBITO: 'Débito',
  CARTAO_CREDITO: 'Crédito',
};

function str(v: unknown): string | undefined {
  return typeof v === 'string' && v.length > 0 ? v : undefined;
}

function num(v: unknown): number | undefined {
  if (typeof v === 'number' && !Number.isNaN(v)) return v;
  if (typeof v === 'string') {
    const n = Number(v);
    return Number.isNaN(n) ? undefined : n;
  }
  return undefined;
}

/** Valor em reais como a tela mostra: 31 vira "R$ 31,00"; 2367 vira "R$ 2.367,00". */
export const brl = reais;

export function formatTransacaoDescricao(tipo: TransacaoTipo, metadata: unknown): string {
  const m = (metadata && typeof metadata === 'object' ? metadata : {}) as Record<string, unknown>;

  if (m.operacao === 'CAPABILITY_CHANGED') {
    return `Recurso do operacao ${str(m.campo) ?? ''}: ${String(m.valorAnterior)} → ${String(m.valorNovo)}`;
  }

  switch (tipo) {
    case 'COMANDA_CRIADA':
      if (m.origem === 'PORTAL_PDV') {
        const n = num(m.numero);
        return `Cliente ${m.reused ? 'voltou à' : 'abriu a'} comanda${n != null ? ` nº ${n}` : ''} pelo portal`;
      }
      {
        // Abertura pelo balcão: número visível e como a equipe identificou a comanda.
        const n = num(m.numero);
        const ident = str(m.identificador);
        const quem = str(m.clienteNome) ?? (m.tipo === 'MESA' && ident ? `mesa ${ident}` : ident);
        return `Comanda${n != null ? ` nº ${n}` : ''} aberta — ${quem ?? 'avulsa'}`;
      }
    case 'COMANDA_ITEM_ADICIONADO': {
      const q = num(m.quantidade) ?? 1;
      const vol = num(m.volumeMl);
      const prod = str(m.produtoNome) ?? 'item';
      return `+ ${q}x ${prod}${vol ? ` (${vol} ml)` : ''}`;
    }
    case 'COMANDA_ITEM_REMOVIDO': {
      const q = num(m.quantidade) ?? 1;
      const prod = str(m.produtoNome) ?? 'item';
      return `− ${q}x ${prod} removido`;
    }
    case 'COMANDA_DESCONTO_APLICADO':
      return `Desconto de ${brl((num(m.desconto) ?? 0))} na comanda`;
    case 'COMANDA_FECHADA': {
      const total = num(m.total);
      const pagamentos = Array.isArray(m.pagamentos) ? m.pagamentos : [];
      const formas = pagamentos
        .map((p) => {
          const row = p as Record<string, unknown>;
          const forma = PAYMENT_LABELS[String(row.forma)] ?? String(row.forma);
          const valor = num(row.valor);
          return valor != null ? `${forma} ${brl(valor)}` : forma;
        })
        .join(', ');
      return `Comanda fechada${total != null ? ` — ${brl(total)}` : ''}${formas ? ` (${formas})` : ''}`;
    }
    case 'COMANDA_CANCELADA':
      return `Comanda cancelada${str(m.clienteNome) ? ` — ${m.clienteNome}` : ''}`;
    case 'EVENTO_CRIADO':
      return `Evento criado — ${str(m.nome) ?? 'sem nome'}`;
    case 'EVENTO_SESSAO_INICIADA':
      return `Sessão iniciada — ${str(m.nome) ?? 'evento'}`;
    case 'EVENTO_ATUALIZADO':
      return `Evento atualizado — ${str(m.nome) ?? 'evento'}`;
    case 'EVENTO_FECHADO':
      return `Evento encerrado — ${str(m.nome) ?? 'evento'}`;
    case 'EVENTO_REABERTO':
      return `Evento reaberto — ${str(m.nome) ?? 'evento'}`;
    case 'EVENTO_EXCLUIDO':
      return `Evento excluído — ${str(m.nome) ?? 'evento'}`;
    case 'EVENTO_CARDAPIO_ATUALIZADO':
      return `Cardápio do evento atualizado`;
    case 'EVENTO_CAIXA_ABERTO':
      return `Caixa do evento aberto — troco ${brl((num(m.trocoInicial) ?? 0))}`;
    case 'EVENTO_CAIXA_MOVIMENTO':
      return `${str(m.tipo) ?? 'Movimento'} no caixa do evento — ${brl((num(m.valor) ?? 0))}`;
    case 'EVENTO_CAIXA_FECHADO':
      return `Caixa do evento fechado`;
    case 'TAP_CHOPE_POSICIONADO': {
      const tap = num(m.tapNumero);
      const novo = str(m.chopeNovo) ?? 'chope';
      const ant = str(m.chopeAnterior);
      return ant
        ? `Tap ${tap ?? '?'}: ${ant} → ${novo}`
        : `Tap ${tap ?? '?'}: ${novo} posicionado`;
    }
    case 'TAP_CHOPE_REMOVIDO':
      return `Tap ${num(m.tapNumero) ?? '?'}: chope removido`;
    case 'TAP_ATIVO_ALTERADO':
      return `Tap ${num(m.tapNumero) ?? '?'} ${m.ativo === false ? 'inativado' : 'reativado'}`;
    case 'CASH_REGISTER_OPENED':
      return `Caixa aberto — troco ${brl((num(m.trocoInicial) ?? 0))}`;
    case 'CASH_MOVEMENT_RECORDED':
      return `${str(m.tipo) ?? 'Movimento'} ${brl((num(m.valor) ?? 0))}`;
    case 'CASH_MOVEMENT_CORRECTED':
      return `Movimento de caixa corrigido — ${brl((num(m.valorOriginal) ?? 0))} → ${brl((num(m.valorCorrigido) ?? 0))}`;
    case 'CASH_REGISTER_CLOSED': {
      const divergenciaCentavos = num(m.divergenciaCentavos);
      const esperadoCentavos = num(m.esperadoCentavos);
      const contadoCentavos = num(m.contadoCentavos);
      if (divergenciaCentavos != null && esperadoCentavos != null && contadoCentavos != null) {
        return fraseFechamentoCaixa({ divergenciaCentavos, esperadoCentavos, contadoCentavos, semContagem: m.semContagem === true });
      }
      // Registros antigos (antes do esperado/contado no metadata): só a divergência.
      return `Caixa fechado${divergenciaCentavos != null ? ` — divergência ${brl(divergenciaCentavos / 100)}` : ''}`;
    }
    case 'CASH_REGISTER_ADMINISTRATIVE_CLOSED':
      return `Caixa encerrado administrativamente — conferência financeira pendente`;
    case 'COMANDA_CRIADA':
      return `Comanda operacao ${str(m.identificador) ?? ''}`.trim();
    case 'COMANDA_FECHADA':
      return `Comanda operacao fechada — ${brl((num(m.total) ?? 0))}`;
    case 'COMANDA_CANCELADA':
      return `Comanda operacao cancelada — ${str(m.identificador) ?? ''}`;
    case 'KITCHEN_ORDER_CREATED': {
      const itens = Array.isArray(m.itens) ? m.itens.length : num(m.qtdItens);
      return `Pedido operacao #${num(m.pedidoNumero) ?? '?'} — ${itens ?? 0} item(ns)`;
    }
    case 'SALE_PAYMENT_RECORDED': {
      const pagamentos = Array.isArray(m.pagamentos) ? m.pagamentos : [];
      const formas = pagamentos
        .map((p) => {
          const row = p as Record<string, unknown>;
          const forma = PAYMENT_LABELS[String(row.forma)] ?? String(row.forma);
          const valor = num(row.valor);
          return valor != null ? `${forma} ${brl(valor)}` : forma;
        })
        .join(', ');
      return `Pagamento recebido${formas ? ` (${formas})` : ''}`;
    }
    case 'COMANDA_GRUPO_FECHADO':
      return `Grupo de comandas fechado — ${num(m.qtdComandas) ?? '?'} conta(s), ${brl((num(m.totalGrupo) ?? 0))}`;
    case 'KITCHEN_ORDER_STATUS_CHANGED':
      return `Pedido ${str(m.estacao) === 'BAR' ? 'bar' : 'cozinha'} ${str(m.statusAnterior) ?? '?'} → ${str(m.status) ?? '?'}`;
    case 'INVENTORY_MOVEMENT':
      return `Estoque ${str(m.operacao) ?? 'movimento'} — ${str(m.produtoNome) ?? 'produto'}`;
    case 'COMANDA_DESCONTO_APLICADO':
      return `Desconto ${num(m.desconto) ?? 0}% na comanda`;
    case 'SALE_COMPLETED':
      return `Venda avulsa — ${brl((num(m.total) ?? 0))}`;
    case 'PORTAL_PEDIDO_CRIADO':
      return num(m.numero) != null
        ? `Pedido${num(m.pedidoNumero) != null ? ` nº ${num(m.pedidoNumero)}` : ''} feito pelo portal na comanda nº ${num(m.numero)}${num(m.itemCount) != null ? ` — ${num(m.itemCount)} item(ns)` : ''}`
        : `Pedido feito pelo portal${str(m.comandaId) ? ` — comanda ${str(m.comandaId)}` : ''}`;
    case 'PORTAL_PEDIDO_RECUSADO':
      return `Pedido portal recusado — ${str(m.motivo) ?? 'sem motivo'}`;
    default:
      return tipo;
  }
}

export async function listTransacoesEvento(params: {
  eventoId: string;
  cervejariaId: string;
  limit?: number;
}) {
  const limit = Math.min(params.limit ?? 200, 500);
  const rows = await prisma.transacaoLog.findMany({
    where: { eventoId: params.eventoId, cervejariaId: params.cervejariaId },
    orderBy: { createdAt: 'desc' },
    take: limit,
    include: {
      usuario: { select: { id: true, nome: true } },
    },
  });

  return rows.map((row) => ({
    id: row.id,
    tipo: row.tipo,
    descricao: formatTransacaoDescricao(row.tipo, row.metadata),
    createdAt: row.createdAt.toISOString(),
    usuario: row.usuario,
    comandaId: row.comandaId,
    metadata: row.metadata,
  }));
}

export function transacoesToCsv(
  rows: Awaited<ReturnType<typeof listTransacoesEvento>>,
): string {
  const header = 'data_hora,tipo,descricao,usuario,comanda_id';
  const lines = rows.map((r) =>
    csvRow([r.createdAt, r.tipo, r.descricao, r.usuario?.nome ?? '', r.comandaId ?? '']),
  );
  return [header, ...lines].join('\n');
}
