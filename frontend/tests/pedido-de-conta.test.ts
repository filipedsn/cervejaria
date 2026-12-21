import assert from 'node:assert/strict';
import test from 'node:test';
import {
  anotarPedidosJaExistentes,
  pedidosDeContaPendentes,
  registrarNovosPedidosDeConta,
} from '../src/lib/pedido-de-conta.ts';

const pedido = (comandaId: string, solicitadoEm = '2026-12-20T20:00:00.000Z') => ({ comandaId, solicitadoEm });

test('só a comanda aberta com pedido de conta conta como pendente', () => {
  assert.deepEqual(
    pedidosDeContaPendentes([
      { id: 'a', status: 'ABERTA', solicitacaoPagamentoEm: '2026-12-20T20:00:00.000Z' },
      { id: 'b', status: 'ABERTA', solicitacaoPagamentoEm: null },
      { id: 'c', status: 'FECHADA', solicitacaoPagamentoEm: '2026-12-20T20:00:00.000Z' },
    ]),
    [pedido('a')],
  );
});

test('pedido que já estava lá quando a tela abriu não conta como novo', () => {
  anotarPedidosJaExistentes([pedido('antigo')]);
  assert.equal(registrarNovosPedidosDeConta([pedido('antigo')]), false);
});

test('pedido novo avisa uma vez só', () => {
  assert.equal(registrarNovosPedidosDeConta([pedido('novo')]), true);
  assert.equal(registrarNovosPedidosDeConta([pedido('novo')]), false, 'a lista atualizou: não é outro pedido');
});

test('o cliente que pede de novo depois de resolvido é um pedido novo', () => {
  registrarNovosPedidosDeConta([pedido('volta')]);
  assert.equal(registrarNovosPedidosDeConta([pedido('volta', '2026-12-20T20:30:00.000Z')]), true);
});
