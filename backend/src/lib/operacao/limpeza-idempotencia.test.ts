import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  chaveIdempotenciaExpirada,
  corteIdempotencia,
  limparChavesIdempotenciaAntigas,
} from './limpeza-idempotencia.js';

const DIA = 24 * 60 * 60 * 1000;
const agora = new Date('2026-12-06T12:00:00.000Z');

describe('corte das chaves de idempotência', () => {
  it('fica 30 dias antes de agora por padrão', () => {
    assert.equal(corteIdempotencia(agora).toISOString(), '2026-11-06T12:00:00.000Z');
  });

  it('só a chave estritamente mais antiga que o corte expira', () => {
    const corte = corteIdempotencia(agora);
    assert.equal(chaveIdempotenciaExpirada(new Date(corte.getTime() - 1), corte), true);
    assert.equal(chaveIdempotenciaExpirada(corte, corte), false);
    assert.equal(chaveIdempotenciaExpirada(new Date(agora.getTime() - 29 * DIA), corte), false);
  });

  it('recusa retenção menor que 1 dia', () => {
    assert.throws(() => corteIdempotencia(agora, 0));
    assert.throws(() => corteIdempotencia(agora, 1.5));
  });
});

function clienteFalso(datas: Date[]) {
  let linhas = datas.map((createdAt, i) => ({ idempotencyKey: `chave-${i}`, createdAt }));
  const chamadas = { findMany: 0, deleteMany: 0 };
  const client = {
    portalPedidoOperacaoRequest: {
      findMany: async (args: { where: { createdAt: { lt: Date } }; take: number }) => {
        chamadas.findMany += 1;
        return linhas
          .filter((l) => l.createdAt < args.where.createdAt.lt)
          .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
          .slice(0, args.take)
          .map(({ idempotencyKey }) => ({ idempotencyKey }));
      },
      deleteMany: async (args: { where: { idempotencyKey: { in: string[] }; createdAt: { lt: Date } } }) => {
        chamadas.deleteMany += 1;
        const antes = linhas.length;
        linhas = linhas.filter((l) => !(args.where.idempotencyKey.in.includes(l.idempotencyKey) && l.createdAt < args.where.createdAt.lt));
        return { count: antes - linhas.length };
      },
    },
  };
  return { client: client as never, chamadas, restantes: () => linhas };
}

describe('limparChavesIdempotenciaAntigas', () => {
  it('apaga só as chaves com mais de 30 dias, em lotes', async () => {
    const antigas = Array.from({ length: 7 }, (_, i) => new Date(agora.getTime() - (31 + i) * DIA));
    const recentes = [new Date(agora.getTime() - 29 * DIA), new Date(agora.getTime() - DIA), agora];
    const fake = clienteFalso([...antigas, ...recentes]);
    const resultado = await limparChavesIdempotenciaAntigas(fake.client, { agora, lote: 3 });
    assert.deepEqual(resultado, { corte: '2026-11-06T12:00:00.000Z', apagadas: 7, lotes: 3, restamAntigas: false });
    assert.equal(fake.restantes().length, 3);
    assert.ok(fake.restantes().every((l) => l.createdAt >= new Date(resultado.corte)));
  });

  it('para no limite de lotes e avisa que ainda restam antigas', async () => {
    const antigas = Array.from({ length: 10 }, (_, i) => new Date(agora.getTime() - (40 + i) * DIA));
    const fake = clienteFalso(antigas);
    const resultado = await limparChavesIdempotenciaAntigas(fake.client, { agora, lote: 2, maxLotes: 3 });
    assert.equal(resultado.apagadas, 6);
    assert.equal(resultado.restamAntigas, true);
    assert.equal(fake.restantes().length, 4);
  });

  it('não apaga nada quando não há chave antiga', async () => {
    const fake = clienteFalso([new Date(agora.getTime() - 5 * DIA)]);
    const resultado = await limparChavesIdempotenciaAntigas(fake.client, { agora });
    assert.deepEqual(resultado, { corte: '2026-11-06T12:00:00.000Z', apagadas: 0, lotes: 0, restamAntigas: false });
    assert.equal(fake.chamadas.deleteMany, 0);
  });
});
