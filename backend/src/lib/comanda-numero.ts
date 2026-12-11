import { createHash } from 'crypto';
import type { Prisma } from '@prisma/client';

type TxClient = Prisma.TransactionClient;

function lockKeyComandaOperacaoTurno(cervejariaId: string, pontoVendaId: string, abertoEm: Date): bigint {
  const digest = createHash('sha256')
    .update(`comanda-operacao:${cervejariaId}:${pontoVendaId}:${abertoEm.toISOString()}`)
    .digest();
  return BigInt.asIntN(64, digest.readBigUInt64BE(0));
}

/** Numero sequencial da comanda no turno de caixa aberto (nao inclui vendas avulsas). */
export async function proximoNumeroComandaOperacaoTurno(
  tx: TxClient,
  cervejariaId: string,
  pontoVendaId: string,
  turnoAbertoEm: Date,
): Promise<number> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(${lockKeyComandaOperacaoTurno(cervejariaId, pontoVendaId, turnoAbertoEm)})`;

  const ultimo = await tx.comanda.findFirst({
    where: {
      origem: 'CAIXA',
      pontoVenda: { cervejariaId },
      pontoVendaId,
      tipo: { not: 'AVULSA' },
      createdAt: { gte: turnoAbertoEm },
    },
    orderBy: { numero: 'desc' },
    select: { numero: true },
  });

  return (ultimo?.numero ?? 0) + 1;
}
