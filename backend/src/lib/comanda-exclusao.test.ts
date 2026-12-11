import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  apagarComandasCanceladasDoEvento,
  desvincularComandasCanceladasDoCliente,
  MOTIVO_CANCELADA_COM_FINANCEIRO,
} from './comanda-exclusao.js';

type Chamada = { modelo: string; op: string; args: unknown };

function dbFalso(opts: { canceladas: string[]; pagamentos?: number; contas?: number }) {
  const chamadas: Chamada[] = [];
  const registrar = (modelo: string, op: string, resultado: unknown) => async (args: unknown) => {
    chamadas.push({ modelo, op, args });
    return resultado;
  };
  const db = {
    comanda: {
      findMany: registrar('comanda', 'findMany', opts.canceladas.map((id) => ({ id }))),
      deleteMany: registrar('comanda', 'deleteMany', { count: opts.canceladas.length }),
      updateMany: registrar('comanda', 'updateMany', { count: 2 }),
    },
    pagamento: { count: registrar('pagamento', 'count', opts.pagamentos ?? 0) },
    contaReceber: { count: registrar('contaReceber', 'count', opts.contas ?? 0) },
    pedidoCliente: { deleteMany: registrar('pedidoCliente', 'deleteMany', { count: 0 }) },
    pedidoOperacao: { deleteMany: registrar('pedidoOperacao', 'deleteMany', { count: 0 }) },
    itemComanda: { deleteMany: registrar('itemComanda', 'deleteMany', { count: 0 }) },
  };
  return { db: db as never, chamadas };
}

const apagamentos = (chamadas: Chamada[]) =>
  chamadas.filter((c) => c.op === 'deleteMany').map((c) => c.modelo);

test('evento sem comanda cancelada: nada é apagado', async () => {
  const { db, chamadas } = dbFalso({ canceladas: [] });
  const r = await apagarComandasCanceladasDoEvento(db, 'ev1');
  assert.deepEqual(r, { ok: true, apagadas: 0 });
  assert.deepEqual(apagamentos(chamadas), []);
  const busca = chamadas.find((c) => c.modelo === 'comanda' && c.op === 'findMany');
  assert.deepEqual((busca?.args as { where: unknown }).where, { eventoId: 'ev1', status: 'CANCELADA' });
});

test('cancelada com pagamento: recusa e não apaga nada', async () => {
  const { db, chamadas } = dbFalso({ canceladas: ['c1'], pagamentos: 1 });
  const r = await apagarComandasCanceladasDoEvento(db, 'ev1');
  assert.deepEqual(r, { ok: false, motivo: MOTIVO_CANCELADA_COM_FINANCEIRO });
  assert.deepEqual(apagamentos(chamadas), []);
});

test('cancelada com conta a receber: recusa e não apaga nada', async () => {
  const { db, chamadas } = dbFalso({ canceladas: ['c1'], contas: 1 });
  const r = await apagarComandasCanceladasDoEvento(db, 'ev1');
  assert.equal(r.ok, false);
  assert.deepEqual(apagamentos(chamadas), []);
});

test('canceladas sem financeiro: apaga filhos antes da comanda e só as canceladas', async () => {
  const { db, chamadas } = dbFalso({ canceladas: ['c1', 'c2'] });
  const r = await apagarComandasCanceladasDoEvento(db, 'ev1');
  assert.deepEqual(r, { ok: true, apagadas: 2 });
  assert.deepEqual(apagamentos(chamadas), ['pedidoCliente', 'pedidoOperacao', 'itemComanda', 'comanda']);
  const ultima = chamadas.filter((c) => c.op === 'deleteMany').at(-1);
  assert.deepEqual((ultima?.args as { where: unknown }).where, { id: { in: ['c1', 'c2'] }, status: 'CANCELADA' });
});

test('exclusão de cliente: canceladas ficam, só perdem o vínculo', async () => {
  const { db, chamadas } = dbFalso({ canceladas: [] });
  const n = await desvincularComandasCanceladasDoCliente(db, 'cl1');
  assert.equal(n, 2);
  assert.deepEqual(chamadas, [{
    modelo: 'comanda',
    op: 'updateMany',
    args: { where: { clienteId: 'cl1', status: 'CANCELADA' }, data: { clienteId: null } },
  }]);
});
