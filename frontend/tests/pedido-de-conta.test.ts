import assert from 'node:assert/strict';
import test from 'node:test';
import {
  anotarPedidosJaExistentes,
  pedidosDeContaPendentes,
  registrarNovosPedidosDeConta,
  temPedidoDeContaChamando,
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

test('pedido que já estava lá quando a tela abriu não avisa nem mantém o alarme', () => {
  anotarPedidosJaExistentes([pedido('antigo')]);
  assert.equal(registrarNovosPedidosDeConta([pedido('antigo')]), false);
  assert.equal(temPedidoDeContaChamando([pedido('antigo')]), false);
});

test('pedido novo avisa uma vez só, e o alarme continua até ele ser resolvido', () => {
  assert.equal(registrarNovosPedidosDeConta([pedido('novo')]), true);
  assert.equal(registrarNovosPedidosDeConta([pedido('novo')]), false, 'a lista atualizou: não é outro pedido');
  assert.equal(temPedidoDeContaChamando([pedido('antigo'), pedido('novo')]), true);
  assert.equal(temPedidoDeContaChamando([pedido('antigo')]), false, 'resolvido');
});

test('abrir a lista não silencia o pedido que já tinha avisado dentro da comanda', () => {
  registrarNovosPedidosDeConta([pedido('ouvido')]);
  anotarPedidosJaExistentes([pedido('ouvido')]);
  assert.equal(temPedidoDeContaChamando([pedido('ouvido')]), true);
});

test('o cliente que pede de novo depois de resolvido é um pedido novo', () => {
  registrarNovosPedidosDeConta([pedido('volta')]);
  assert.equal(registrarNovosPedidosDeConta([pedido('volta', '2026-12-20T20:30:00.000Z')]), true);
});
