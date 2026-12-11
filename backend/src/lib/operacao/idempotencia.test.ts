import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Prisma } from '@prisma/client';
import {
  CHAVE_EM_OUTRA_OPERACAO,
  comandaDaChave,
  comandaDaChaveAposConflito,
  frasePagamentoRepetido,
  fraseRecebimentoRepetido,
  fraseVendaRepetida,
  registrarChave,
} from './idempotencia.js';

/** TAP-213: reenviar a mesma venda ou cobrança devolve o que já foi gravado, nunca grava de novo. */

const CHAVE = '7d1f8a52-3c1e-4b8e-9a51-2f0c7f9d1e10';

function fakeDb(inicial: Record<string, { cervejariaId: string; comandaId: string }> = {}) {
  const linhas = { ...inicial };
  return {
    linhas,
    portalPedidoOperacaoRequest: {
      findUnique: async ({ where }: { where: { idempotencyKey: string } }) => linhas[where.idempotencyKey] ?? null,
      create: async ({ data }: { data: { idempotencyKey: string; cervejariaId: string; comandaId: string } }) => {
        if (linhas[data.idempotencyKey]) throw new Prisma.PrismaClientKnownRequestError('dup', { code: 'P2002', clientVersion: 'test' });
        linhas[data.idempotencyKey] = { cervejariaId: data.cervejariaId, comandaId: data.comandaId };
        return data;
      },
    },
  } as never as Parameters<typeof comandaDaChave>[0] & { linhas: typeof linhas };
}

test('chave nova não tem comanda; depois de registrada, devolve a comanda', async () => {
  const db = fakeDb();
  assert.equal(await comandaDaChave(db, CHAVE, 'emp'), null);
  await registrarChave(db, CHAVE, 'emp', 'cmd1');
  assert.equal(await comandaDaChave(db, CHAVE, 'emp'), 'cmd1');
  assert.equal(await comandaDaChave(db, CHAVE, 'emp', 'cmd1'), 'cmd1');
});

test('chave de outra empresa ou de outra comanda é recusada com 409', async () => {
  const db = fakeDb({ [CHAVE]: { cervejariaId: 'emp', comandaId: 'cmd1' } });
  await assert.rejects(comandaDaChave(db, CHAVE, 'outra'), (err: Error & { statusCode?: number }) => err.message === CHAVE_EM_OUTRA_OPERACAO && err.statusCode === 409);
  await assert.rejects(comandaDaChave(db, CHAVE, 'emp', 'cmd2'), (err: Error & { statusCode?: number }) => err.statusCode === 409);
});

test('conflito na chave primária devolve a comanda da primeira requisição', async () => {
  const db = fakeDb({ [CHAVE]: { cervejariaId: 'emp', comandaId: 'cmd1' } });
  const dup = await registrarChave(db, CHAVE, 'emp', 'cmd9').catch((err: unknown) => err);
  assert.equal(await comandaDaChaveAposConflito(db, dup, CHAVE, 'emp'), 'cmd1');
  assert.equal(await comandaDaChaveAposConflito(db, dup, undefined, 'emp'), null);
  assert.equal(await comandaDaChaveAposConflito(db, new Error('outro erro'), CHAVE, 'emp'), null);
});

test('frases da repetição só usam o número da comanda', () => {
  assert.equal(fraseVendaRepetida(12), 'Venda repetida ignorada — comanda nº 12 já estava registrada');
  assert.equal(fraseVendaRepetida(null), 'Venda repetida ignorada — a venda já estava registrada');
  assert.equal(frasePagamentoRepetido(7), 'Pagamento repetido ignorado — comanda nº 7 já estava fechada');
  assert.equal(fraseRecebimentoRepetido(), 'Recebimento repetido ignorado — a conta pendente já tinha este recebimento');
});
