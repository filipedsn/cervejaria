import { test } from 'node:test';
import assert from 'node:assert/strict';
import { desvincularComandasCanceladasDoCliente } from './comanda-exclusao.js';

type Chamada = { modelo: string; op: string; args: unknown };

function dbFalso() {
  const chamadas: Chamada[] = [];
  const db = {
    comanda: {
      updateMany: async (args: unknown) => {
        chamadas.push({ modelo: 'comanda', op: 'updateMany', args });
        return { count: 2 };
      },
    },
  };
  return { db: db as never, chamadas };
}

test('exclusão de cliente: canceladas ficam, só perdem o vínculo', async () => {
  const { db, chamadas } = dbFalso();
  const n = await desvincularComandasCanceladasDoCliente(db, 'cl1');
  assert.equal(n, 2);
  assert.deepEqual(chamadas, [{
    modelo: 'comanda',
    op: 'updateMany',
    args: { where: { clienteId: 'cl1', status: 'CANCELADA' }, data: { clienteId: null } },
  }]);
});
