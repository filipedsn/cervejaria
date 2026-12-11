import assert from 'node:assert/strict';
import test from 'node:test';
import { DomainError } from '../domain-error.js';
import { assertMesmasPendencias, dividirPagamentos, fraseCobrouPendencias, resumoPendencias, type PendenciaCliente } from './pendencias-cliente.js';

const conta = (id: string, saldoCentavos: number, comandaNumero = 7): PendenciaCliente => ({
  id, comandaId: `c-${id}`, comandaNumero, diaOperacional: '2026-12-03', saldoCentavos,
});

test('aviso soma o saldo das contas pendentes do cliente', () => {
  assert.deepEqual(resumoPendencias([conta('a', 2550), conta('b', 1950, 9)]), {
    quantidade: 2,
    saldo: 45,
    contas: [
      { id: 'a', comandaNumero: 7, diaOperacional: '2026-12-03', saldo: 25.5 },
      { id: 'b', comandaNumero: 9, diaOperacional: '2026-12-03', saldo: 19.5 },
    ],
  });
});

test('cobrar junto só vale para as mesmas contas que o atendente viu', () => {
  assert.doesNotThrow(() => assertMesmasPendencias(['b', 'a'], [conta('a', 1), conta('b', 1)]));
  assert.throws(() => assertMesmasPendencias(['a'], [conta('a', 1), conta('b', 1)]), (e: unknown) => e instanceof DomainError && e.code === 'PENDENCIA_MUDOU' && e.statusCode === 409);
  assert.throws(() => assertMesmasPendencias(['a'], []), (e: unknown) => e instanceof DomainError && e.code === 'PENDENCIA_INEXISTENTE');
});

test('pagamento único é repartido entre a comanda e cada conta, na ordem', () => {
  const partes = dividirPagamentos(
    [{ forma: 'DINHEIRO', valor: 50, valorRecebido: 60, troco: 10 }, { forma: 'PIX', valor: 25, troco: null }],
    [3000, 2550, 1950],
  );
  assert.deepEqual(partes, [
    [{ forma: 'DINHEIRO', valor: 30, valorRecebido: 40, troco: 10 }],
    [{ forma: 'DINHEIRO', valor: 20, troco: null }, { forma: 'PIX', valor: 5.5, troco: null }],
    [{ forma: 'PIX', valor: 19.5, troco: null }],
  ]);
});

test('comanda já toda paga em itens: a pendência leva o pagamento inteiro', () => {
  assert.deepEqual(dividirPagamentos([{ forma: 'PIX', valor: 12, troco: null }], [0, 1200]), [[], [{ forma: 'PIX', valor: 12, troco: null }]]);
});

test('pagamento que não fecha com comanda + pendência é recusado', () => {
  assert.throws(() => dividirPagamentos([{ forma: 'PIX', valor: 10, troco: null }], [500, 600]), /somam 10.00 e a conta é 11.00/);
});

test('frase da trilha diz quantas contas e quanto entrou junto', () => {
  assert.equal(fraseCobrouPendencias({ comandaNumero: 12, quantidade: 2, valor: 45 }), 'Recebidas junto 2 contas pendentes do cliente na comanda nº 12 · R$ 45,00');
  assert.equal(fraseCobrouPendencias({ comandaNumero: null, quantidade: 1, valor: 8 }), 'Recebidas junto 1 conta pendente do cliente · R$ 8,00');
});
