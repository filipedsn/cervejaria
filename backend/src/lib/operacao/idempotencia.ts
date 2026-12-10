import type { Prisma } from '@prisma/client';
import { isUniqueViolation } from '../prisma-errors.js';

/**
 * TAP-213: chave de envio para operações de caixa que não podem acontecer duas vezes quando a rede
 * reenvia a requisição (venda avulsa, pagamento). Reaproveita a tabela de chaves do lançamento de
 * itens (`PortalPedidoOperacaoRequest`: chave → empresa + comanda), sem migração.
 *
 * A chave é um UUID gerado pelo cliente a cada ação. Repetir a chave devolve o resultado já gravado;
 * usar a chave em outra empresa ou outra comanda é recusado.
 */

export const CHAVE_EM_OUTRA_OPERACAO = 'Esta chave de envio já foi utilizada em outra operação.';

type Db = Pick<Prisma.TransactionClient, 'portalPedidoOperacaoRequest'>;

/**
 * Comanda já registrada com esta chave, ou null se a chave é nova.
 * Lança 409 se a chave pertence a outra empresa ou, quando `comandaId` é informado, a outra comanda.
 */
export async function comandaDaChave(db: Db, chave: string, cervejariaId: string, comandaId?: string): Promise<string | null> {
  const anterior = await db.portalPedidoOperacaoRequest.findUnique({
    where: { idempotencyKey: chave },
    select: { cervejariaId: true, comandaId: true },
  });
  if (!anterior) return null;
  if (anterior.cervejariaId !== cervejariaId || (comandaId !== undefined && anterior.comandaId !== comandaId)) {
    throw Object.assign(new Error(CHAVE_EM_OUTRA_OPERACAO), { statusCode: 409 });
  }
  return anterior.comandaId;
}

export async function registrarChave(db: Db, chave: string, cervejariaId: string, comandaId: string): Promise<void> {
  await db.portalPedidoOperacaoRequest.create({ data: { idempotencyKey: chave, cervejariaId, comandaId } });
}

/**
 * Duas requisições com a mesma chave ao mesmo tempo: a segunda bate na chave primária e é desfeita.
 * Devolve a comanda da primeira, ou null se o erro não foi da chave (o chamador relança).
 */
export async function comandaDaChaveAposConflito(
  db: Db,
  err: unknown,
  chave: string | undefined,
  cervejariaId: string,
  comandaId?: string,
): Promise<string | null> {
  if (!chave || !isUniqueViolation(err)) return null;
  return comandaDaChave(db, chave, cervejariaId, comandaId);
}

export function fraseVendaRepetida(numero: number | null | undefined): string {
  return numero ? `Venda repetida ignorada — comanda nº ${numero} já estava registrada` : 'Venda repetida ignorada — a venda já estava registrada';
}

export function frasePagamentoRepetido(numero: number | null | undefined): string {
  return numero ? `Pagamento repetido ignorado — comanda nº ${numero} já estava fechada` : 'Pagamento repetido ignorado — a comanda já estava fechada';
}

export function frasePagamentoItensRepetido(numero: number | null | undefined): string {
  return numero ? `Pagamento de itens repetido ignorado — comanda nº ${numero} já tinha este pagamento` : 'Pagamento de itens repetido ignorado — a comanda já tinha este pagamento';
}

export function fraseRecebimentoRepetido(): string {
  return 'Recebimento repetido ignorado — a conta pendente já tinha este recebimento';
}
