import type { Prisma } from '@prisma/client';

/**
 * Travas de itens da comanda. O restante deste serviço (lançar e remover item,
 * desconto e cardápio do modelo por evento) saiu no TAP-220; a comanda do PDV
 * único vive em `lib/operacao/`.
 */
function comandaItemsLockKey(comandaId: string) {
  return `comanda-items:${comandaId}`;
}

export async function lockComandaItemsInTx(tx: Prisma.TransactionClient, comandaId: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(abs(hashtext(${comandaItemsLockKey(comandaId)})))`;
}

/**
 * Locks are taken in a deterministic order for operations involving more than
 * one comanda (such as group closing), avoiding lock-order inversions.
 */
export async function lockComandasInTx(tx: Prisma.TransactionClient, comandaIds: readonly string[]) {
  for (const comandaId of [...new Set(comandaIds)].sort()) {
    await lockComandaItemsInTx(tx, comandaId);
  }
}
