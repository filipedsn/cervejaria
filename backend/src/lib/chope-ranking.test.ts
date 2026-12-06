import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { aggregateChopeRanking, dateToMesKey, mesToDateRange, mesesDisponiveisFromDates, withRankingPosicao } from './chope-ranking.js';

describe('calendário do ranking mensal', () => {
  it('usa o primeiro dia inclusivo e o próximo mês exclusivo em UTC', () => {
    const range = mesToDateRange('2026-10');
    assert.ok(range);
    assert.equal(range.gte.toISOString(), '2026-10-01T00:00:00.000Z');
    assert.equal(range.lt.toISOString(), '2026-11-01T00:00:00.000Z');
    assert.equal(dateToMesKey(new Date('2026-10-01T00:00:00.000Z')), '2026-10');
    assert.equal(dateToMesKey(new Date('2026-10-31T00:00:00.000Z')), '2026-10');
    assert.equal(dateToMesKey(new Date('2026-11-01T00:00:00.000Z')), '2026-11');
  });

  it('ordena meses pelo universo de datas de vendas', () => {
    assert.deepEqual(mesesDisponiveisFromDates([
      new Date('2026-10-01T00:00:00.000Z'),
      new Date('2026-10-31T00:00:00.000Z'),
      new Date('2026-11-01T00:00:00.000Z'),
      null,
    ]), ['2026-11', '2026-10']);
  });
});

describe('ranking da TV sem telefone (LGPD, TAP-227)', () => {
  it('o payload leva nome e consumo, nunca o telefone; homônimos ficam separados pelo id', () => {
    const chope = { tipo: 'BEBIDA', formato: 'CHOPE' } as never;
    const item = { volumeMl: 500, quantidade: 1, precoUnit: 15, produto: chope };
    const rows = withRankingPosicao(aggregateChopeRanking([
      { clienteId: 'c1', cliente: { nome: 'Pessoa Ficticia', telefone: '00900000001' } as never, itens: [item, item] },
      { clienteId: 'c2', cliente: { nome: 'Pessoa Ficticia', telefone: '00900000002' } as never, itens: [item] },
    ]));
    assert.equal(rows.length, 2);
    assert.deepEqual(rows.map((r) => [r.posicao, r.clienteId, r.totalMl]), [[1, 'c1', 1000], [2, 'c2', 500]]);
    for (const row of rows) assert.deepEqual(Object.keys(row).sort(), ['clienteId', 'nome', 'pedidos', 'posicao', 'totalMl', 'totalValor']);
    assert.ok(!JSON.stringify(rows).includes('009000000'));
  });
});
