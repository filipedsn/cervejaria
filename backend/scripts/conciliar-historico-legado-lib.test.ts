import assert from 'node:assert/strict';
import test from 'node:test';
import {
  compararRanking,
  compararTotais,
  explicarNaoMapeada,
  mesesEntre,
  porFormaDeLista,
  rankingTotais,
  somarTotais,
  totaisVazios,
  validarAmbienteConciliacao,
} from './conciliar-historico-legado-lib.js';

const DEV_URL = 'postgresql://usuario:senha@127.0.0.1:5434/cervejaria_dev?schema=public';

test('TAP-218: conciliação só roda no Postgres DEV local', () => {
  assert.doesNotThrow(() => validarAmbienteConciliacao({ NODE_ENV: 'development', DATABASE_URL: DEV_URL }));
  assert.throws(() => validarAmbienteConciliacao({ NODE_ENV: 'production', DATABASE_URL: DEV_URL }), /somente em DEV/);
  assert.throws(() => validarAmbienteConciliacao({ NODE_ENV: 'development', DATABASE_URL: 'postgresql://u:s@10.0.0.5:5434/cervejaria_dev' }), /DEV local/);
  assert.throws(() => validarAmbienteConciliacao({ NODE_ENV: 'development', DATABASE_URL: 'postgresql://u:s@localhost:5432/cervejaria' }), /DEV local/);
  assert.throws(() => validarAmbienteConciliacao({ NODE_ENV: 'development', DATABASE_URL: 'não é url' }), /inválida/);
  assert.throws(() => validarAmbienteConciliacao({ NODE_ENV: 'development', DATABASE_URL: `${DEV_URL}&host=remoto` }), /DEV local/);
  assert.throws(() => validarAmbienteConciliacao({ NODE_ENV: 'development', DATABASE_URL: DEV_URL, PROD_HOST: 'x' }), /produção/);
});

test('TAP-218: totais iguais (com formas na ordem que vier) batem', () => {
  const antiga = { vendido: 10194, comandas: 208, porForma: porFormaDeLista([{ forma: 'PIX', valor: 100 }, { forma: 'DINHEIRO', valor: 50.1 }]) };
  const canonica = { vendido: 10194.001, comandas: 208, porForma: { DINHEIRO: 50.1, PIX: 100 } };
  assert.deepEqual(compararTotais(antiga, canonica), { igual: true, diferencas: [] });
});

test('TAP-218: diferença de vendido, comandas e forma ausente de um lado aparece', () => {
  const antiga = { vendido: 20, comandas: 2, porForma: { PIX: 20 } };
  const cmp = compararTotais(antiga, totaisVazios());
  assert.equal(cmp.igual, false);
  assert.deepEqual(cmp.diferencas, [
    { campo: 'vendido', antiga: 20, canonica: 0, diferenca: -20 },
    { campo: 'comandas', antiga: 2, canonica: 0, diferenca: -2 },
    { campo: 'recebido.PIX', antiga: 20, canonica: 0, diferenca: -20 },
  ]);
});

test('TAP-218: soma de resumos por evento acumula vendido, comandas e formas', () => {
  const soma = somarTotais(
    somarTotais(totaisVazios(), { vendido: 10.1, comandas: 1, porForma: { PIX: 10.1 } }),
    { vendido: 0.2, comandas: 2, porForma: { PIX: 0.2, CARTAO_DEBITO: 5 } },
  );
  assert.deepEqual(soma, { vendido: 10.3, comandas: 3, porForma: { PIX: 10.3, CARTAO_DEBITO: 5 } });
});

test('TAP-218: meses entre dois meses atravessam a virada do ano', () => {
  assert.deepEqual(mesesEntre({ ano: 2026, mes: 11 }, { ano: 2027, mes: 2 }), [
    { ano: 2026, mes: 11 }, { ano: 2026, mes: 12 }, { ano: 2027, mes: 1 }, { ano: 2027, mes: 2 },
  ]);
  assert.deepEqual(mesesEntre({ ano: 2026, mes: 5 }, { ano: 2026, mes: 4 }), []);
});

test('TAP-218: ranking compara litragem por cliente, não só o total', () => {
  const antiga = rankingTotais([{ clienteId: 'c1', totalMl: 300 }, { clienteId: 'c2', totalMl: 600 }]);
  const mesmoTotal = rankingTotais([{ clienteId: 'c1', totalMl: 600 }, { clienteId: 'c2', totalMl: 300 }]);
  const igual = rankingTotais([{ clienteId: 'c2', totalMl: 600 }, { clienteId: 'c1', totalMl: 300 }]);
  assert.equal(compararRanking(antiga, igual).igual, true);
  const cmp = compararRanking(antiga, mesmoTotal);
  assert.equal(cmp.igual, false);
  assert.equal(cmp.clientesDivergentes, 2);
  assert.deepEqual(cmp.totalMl, { antiga: 900, canonica: 900 });
  assert.equal(compararRanking(antiga, rankingTotais([{ clienteId: 'c1', totalMl: 300 }])).clientesDivergentes, 1);
});

test('TAP-218: comanda sem mapeamento explica o motivo', () => {
  const base = { comandaId: 'k1', cervejariaId: 'e1', valor: 10, mesFechamento: '2026-09' };
  assert.equal(explicarNaoMapeada({ ...base, empresaAtiva: false, temPontoVenda: true }), 'empresa inativa');
  assert.equal(explicarNaoMapeada({ ...base, empresaAtiva: false, temPontoVenda: false }), 'empresa inativa; empresa sem ponto de venda, fora da migração PDV');
  assert.match(explicarNaoMapeada({ ...base, empresaAtiva: true, temPontoVenda: true }), /precisa de análise/);
});
