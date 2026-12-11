import assert from 'node:assert/strict';
import test from 'node:test';
import { extractClienteFromMeta, formatSemanticFact } from './semantic-fact.js';
import { screenForHttp } from './semantic-screen.js';

test('frase de lançar item usa produto e cliente do payload', () => {
  const message = formatSemanticFact('KITCHEN_ORDER_CREATED', {
    pedidoNumero: null,
    qtdItens: 1,
    payload: {
      comanda: {
        cliente: { nome: 'Filipe', telefone: '27981283526' },
        pedidos: [{ itens: [{ nome: 'Churrasquinho de boi' }] }],
      },
    },
  });
  assert.equal(message, 'Adicionado Churrasquinho de boi à comanda de Filipe / 27981283526');
});

test('extractClienteFromMeta lê cliente do resumo', () => {
  const c = extractClienteFromMeta({
    payload: { comanda: { cliente: { nome: 'Ana', telefone: '27999999999' } } },
  });
  assert.deepEqual(c, { nome: 'Ana', telefone: '27999999999' });
});

test('estoque com produtoNome vira frase semântica', () => {
  assert.equal(
    formatSemanticFact('INVENTORY_MOVEMENT', { operacao: 'ajuste', produtoNome: 'Água com gás' }),
    'Estoque ajuste de Água com gás',
  );
});

test('tela semântica a partir da rota de pedidos', () => {
  assert.equal(screenForHttp('POST', '/api/operacao/comandas/:id/pedidos'), 'Adicionar itens');
  assert.equal(screenForHttp('POST', '/api/operacao/estoque/entrada'), 'Estoque');
  assert.equal(screenForHttp('POST', '/api/auth/login'), 'Login');
});

test('estoque: a frase cita o produto movimentado, não todos os saldos do payload', () => {
  assert.equal(
    formatSemanticFact('INVENTORY_MOVEMENT', {
      operacao: 'entrada', produtoNome: 'Porção QA',
      payload: { saldos: [{ nome: 'Porção QA' }, { nome: 'Água' }, { nome: 'Cerveja' }] },
    }),
    'Estoque entrada de Porção QA',
  );
});

test('status de pedido vira frase com número do pedido, comanda e estação', () => {
  const payload = { numero: 17, comanda: { numero: 1 } };
  assert.equal(formatSemanticFact('KITCHEN_ORDER_STATUS_CHANGED', { estacao: 'COZINHA', statusAnterior: 'RECEBIDO', status: 'CANCELAMENTO_PENDENTE', payload }),
    'Pedido nº 17 da comanda nº 1 com cancelamento solicitado na cozinha');
  assert.equal(formatSemanticFact('KITCHEN_ORDER_STATUS_CHANGED', { estacao: 'BAR', status: 'PRONTO', payload }), 'Pedido nº 17 da comanda nº 1 pronto no bar');
});

test('comanda aberta sem cliente mostra como a equipe a identificou, ou avulsa', () => {
  // Desde #223 a frase usa o identificador visível (transacao-log.ts, abertura pelo balcão).
  assert.equal(formatSemanticFact('COMANDA_CRIADA', { identificador: 'Mesa 4' }), 'Comanda aberta — Mesa 4');
  assert.equal(formatSemanticFact('COMANDA_CRIADA', {}), 'Comanda aberta — avulsa');
  assert.equal(formatSemanticFact('COMANDA_CRIADA', { clienteNome: 'Ana', clienteTelefone: '27999990000' }), 'Abriu a comanda de Ana / 27999990000');
});
