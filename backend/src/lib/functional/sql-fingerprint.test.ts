import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sqlFingerprint, sqlOperation, sqlTables } from './sql-fingerprint.js';

// Casos de ouro do Anexo E.2: os mesmos valores da implementação de referência em Python.
const GOLDEN: Array<[string, string]> = [
  ['SELECT c.id, c.numero, c.status, c.mesa, c.valor_total, c.aberta_em FROM public.comanda AS c '
    + 'WHERE c.empresa_id = $1 AND c.status = $2 AND c.aberta_em >= $3 ORDER BY c.aberta_em DESC LIMIT $4 OFFSET $5', '649ab768f160ddb6'],
  ['SELECT COUNT(*) FROM public.comanda AS c WHERE c.empresa_id = $1 AND c.status = $2 AND c.aberta_em >= $3', '618c12824bf0b4f4'],
  ['SELECT id FROM envio_pendente WHERE situacao = ? ORDER BY criado_em', '1b998ee15903eb04'],
  ['select id from envio_pendente where situacao = \'PENDENTE\' order by criado_em', '1b998ee15903eb04'],
  ['SELECT id\n  FROM envio_pendente -- fila\n WHERE situacao = :situacao ORDER BY criado_em', '1b998ee15903eb04'],
  ['SELECT i.id, i.codigo, i.peso FROM item_envio i WHERE i.envio_id = ?', '90a424fb25f8d2dc'],
  ['UPDATE envio_pendente SET situacao = ?, enviado_em = ? WHERE id = ?', 'c545653e8f639dd9'],
  ['SELECT * FROM item WHERE id IN (?, ?, ?)', '0647617d80cc6182'],
  ['SELECT * FROM item WHERE id IN (@p1, @p2)', '0647617d80cc6182'],
  ['SELECT * FROM item WHERE criado_em > $1::timestamptz', '7517f313fd36acd5'],
  ['SELECT * FROM item WHERE nome = \'O\'\'Brien\' AND "Codigo" = 10', '54a56dea130ec867'],
];

test('impressão digital reproduz os 11 casos de ouro da referência', () => {
  for (const [sql, expected] of GOLDEN) assert.equal(sqlFingerprint(sql), expected, sql);
});

test('operação e tabelas de comandos do Prisma', () => {
  const sql = 'SELECT "public"."Comanda"."id" FROM "public"."Comanda" LEFT JOIN "quiosque"."PedidoQuiosque" AS "j1" ON 1=1 WHERE "public"."Comanda"."cervejariaId" = $1';
  assert.equal(sqlOperation(sql), 'SELECT');
  assert.deepEqual(sqlTables(sql), ['public.Comanda', 'quiosque.PedidoQuiosque']);
  assert.equal(sqlOperation('INSERT INTO "public"."ItemComanda" ("id") VALUES ($1)'), 'INSERT');
  assert.deepEqual(sqlTables('UPDATE "public"."Comanda" SET "status" = $1'), ['public.Comanda']);
  assert.equal(sqlOperation('COMMIT'), 'COMMIT');
});
