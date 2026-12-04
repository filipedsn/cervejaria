import assert from 'node:assert/strict';
import { test } from 'node:test';
import { snapshotObject } from './object-snapshot.js';

test('preserva atributos de negócio e distingue null de ausente', () => {
  const snap = snapshotObject({ status: 'ABERTA', pontoVendaId: null, dia: undefined, quantidade: 2 }, 'ComandaFiltro');
  assert.equal(snap.type, 'ComandaFiltro');
  assert.deepEqual(snap.data, { status: 'ABERTA', pontoVendaId: null, quantidade: 2 });
  assert.equal(snap.truncated, undefined);
});

test('decimal, inteiro grande, data, binário e ciclo', () => {
  const decimal = { d: [1], e: 0, s: 1, toFixed: () => '12.50', toString: () => '12.5', constructor: { name: 'Decimal' } };
  const cyc: Record<string, unknown> = { id: 'c1' };
  cyc.self = cyc;
  const snap = snapshotObject({
    total: decimal,
    grande: 2 ** 60,
    criadoEm: new Date('2026-12-02T10:00:00.000Z'),
    foto: Buffer.from('abc'),
    cyc,
  });
  const data = snap.data as Record<string, unknown>;
  assert.equal(data.total, '12.5');
  assert.equal(data.grande, String(2 ** 60));
  assert.equal(data.criadoEm, '2026-12-02T10:00:00.000Z');
  assert.deepEqual(data.foto, { $binary: { length: 3 } });
  assert.deepEqual(data.cyc, { id: 'c1', self: { $ref: 'cyc' } });
});

test('K05: atributo sensível sai mascarado com o caminho em redacted_paths', () => {
  const snap = snapshotObject({ usuario: { nome: 'Gerente', senhaHash: '$2b$10$' + 'a'.repeat(53) }, token: 'x' });
  assert.deepEqual(snap.data, { usuario: { nome: 'Gerente', senhaHash: '[REDACTED]' }, token: '[REDACTED]' });
  assert.deepEqual(snap.redacted_paths, ['usuario.senhaHash', 'token']);
  assert.doesNotMatch(JSON.stringify(snap), /\$2b\$/);
});

test('lista grande é cortada e marcada; objeto respeita o limite de bytes', () => {
  const itens = Array.from({ length: 500 }, (_, i) => ({ id: `it-${i}`, nome: 'x'.repeat(200) }));
  const snap = snapshotObject({ itens }, 'Comanda', { maxBytes: 4_000, maxDepth: 8, maxArray: 50, maxString: 2_000 });
  assert.equal(snap.truncated, true);
  assert.ok(snap.bytes <= 4_000);
  assert.ok(Array.isArray((snap.data as { itens: unknown[] }).itens));
});
