import type { Prisma } from '@prisma/client';
import { DomainError } from '../domain-error.js';
import { reais as formatarReais } from '../functional/frases-operacao.js';
import { centavos, reais, type PagamentoResolvido } from './venda.js';

/**
 * TAP-233: conta pendente de um cliente que volta. A comanda aberta avisa quanto ele
 * deve, e o fechamento pode cobrar a pendência junto (opcional, quem pode receber conta).
 */

type Db = Pick<Prisma.TransactionClient, 'contaReceber'>;

export interface PendenciaCliente {
  id: string;
  comandaId: string;
  comandaNumero: number | null;
  diaOperacional: string | null;
  saldoCentavos: number;
}

/** Contas do caixa ainda com saldo, da mais antiga para a mais nova (é a ordem da quitação). */
export async function listarPendenciasCliente(
  db: Db,
  params: { cervejariaId: string; clienteId: string; excluirComandaId?: string },
): Promise<PendenciaCliente[]> {
  const contas = await db.contaReceber.findMany({
    where: {
      clienteId: params.clienteId,
      cliente: { cervejariaId: params.cervejariaId },
      comanda: {
        origem: 'CAIXA',
        status: 'FECHADA',
        ...(params.excluirComandaId ? { id: { not: params.excluirComandaId } } : {}),
      },
    },
    select: {
      id: true,
      comandaId: true,
      valorOriginal: true,
      comanda: { select: { numero: true, diaOperacional: true } },
      pagamentos: { select: { valor: true } },
    },
    orderBy: { createdAt: 'asc' },
  });
  return contas
    .map((conta) => ({
      id: conta.id,
      comandaId: conta.comandaId,
      comandaNumero: conta.comanda.numero,
      diaOperacional: conta.comanda.diaOperacional ? conta.comanda.diaOperacional.toISOString().slice(0, 10) : null,
      saldoCentavos: centavos(conta.valorOriginal) - conta.pagamentos.reduce((soma, p) => soma + centavos(p.valor), 0),
    }))
    .filter((conta) => conta.saldoCentavos > 0);
}

/** O que a tela mostra no aviso da comanda. */
export function resumoPendencias(contas: PendenciaCliente[]) {
  return {
    quantidade: contas.length,
    saldo: reais(contas.reduce((soma, conta) => soma + conta.saldoCentavos, 0)),
    contas: contas.map((conta) => ({
      id: conta.id,
      comandaNumero: conta.comandaNumero,
      diaOperacional: conta.diaOperacional,
      saldo: reais(conta.saldoCentavos),
    })),
  };
}

/**
 * O atendente cobrou as contas que viu na tela. Se outra pessoa recebeu ou deixou nova
 * pendência nesse meio tempo, a cobrança para: cobrar outro valor sem ele ver é pior.
 */
export function assertMesmasPendencias(vistas: string[], atuais: PendenciaCliente[]): void {
  const atuaisIds = new Set(atuais.map((conta) => conta.id));
  const iguais = vistas.length === atuaisIds.size && vistas.every((id) => atuaisIds.has(id));
  if (atuais.length === 0) {
    throw new DomainError('PENDENCIA_INEXISTENTE', 409, 'Este cliente não tem mais conta pendente. Atualize a comanda.');
  }
  if (!iguais) {
    throw new DomainError('PENDENCIA_MUDOU', 409, 'As contas pendentes do cliente mudaram. Atualize a comanda antes de cobrar.');
  }
}

/**
 * Reparte os pagamentos já conferidos entre as partes (comanda primeiro, depois cada conta),
 * na ordem em que foram informados. Um pagamento pode cair em duas partes; o troco fica
 * no primeiro pedaço do pagamento em dinheiro.
 */
export function dividirPagamentos(pagamentos: PagamentoResolvido[], partesCentavos: number[]): PagamentoResolvido[][] {
  const total = pagamentos.reduce((soma, p) => soma + centavos(p.valor), 0);
  const devido = partesCentavos.reduce((soma, parte) => soma + parte, 0);
  if (total !== devido) {
    throw new DomainError('PAGAMENTO_INVALIDO', 400, `Os pagamentos somam ${reais(total).toFixed(2)} e a conta é ${reais(devido).toFixed(2)}`);
  }
  const resultado: PagamentoResolvido[][] = partesCentavos.map(() => []);
  let parte = 0;
  let faltaNaParte = partesCentavos[0] ?? 0;
  for (const pagamento of pagamentos) {
    let restante = centavos(pagamento.valor);
    let primeiroPedaco = true;
    while (restante > 0) {
      while (faltaNaParte === 0) faltaNaParte = partesCentavos[++parte]!;
      const pedaco = Math.min(restante, faltaNaParte);
      const { valorRecebido, troco, ...base } = pagamento;
      const comTroco = primeiroPedaco && troco !== null && troco !== undefined;
      resultado[parte]!.push({
        ...base,
        valor: reais(pedaco),
        ...(comTroco ? { valorRecebido: reais(pedaco + centavos(troco)), troco } : { troco: null }),
      });
      primeiroPedaco = false;
      restante -= pedaco;
      faltaNaParte -= pedaco;
    }
  }
  return resultado;
}

export function fraseCobrouPendencias(params: { comandaNumero: number | null; quantidade: number; valor: number }): string {
  const contas = params.quantidade === 1 ? '1 conta pendente' : `${params.quantidade} contas pendentes`;
  const comanda = params.comandaNumero != null ? ` na comanda nº ${params.comandaNumero}` : '';
  return `Recebidas junto ${contas} do cliente${comanda} · ${formatarReais(params.valor)}`;
}
