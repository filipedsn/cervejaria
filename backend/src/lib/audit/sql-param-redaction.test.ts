import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatSqlForAudit } from '../prisma-query-audit.js';
import {
  REDACTED,
  REDACTED_LITERAL,
  columnsForPlaceholders,
  redactSqlLiterals,
  redactSqlParams,
} from './sql-param-redaction.js';

// Valores de teste: hash no formato bcrypt, sem relação com senha real.
const FAKE_BCRYPT = '$2b$10$' + 'a'.repeat(53);
const FAKE_TOKEN_HASH = 'f'.repeat(64);

test('INSERT do provisionamento: senhaHash some, e-mail e nome de negócio permanecem (caso do admin)', () => {
  const sql = 'INSERT INTO "public"."Usuario" ("id","email","nome","senhaHash","papel","cervejariaId") '
    + 'VALUES ($1,$2,$3,$4,CAST($5::text AS "public"."Papel"),$6) RETURNING "public"."Usuario"."id"';
  const params = ['usr-1', 'gerente@example.test', 'Gerente Teste', FAKE_BCRYPT, 'ADMIN', 'cerv-1'];

  const out = redactSqlParams(sql, params);

  assert.deepEqual(out.values, ['usr-1', 'gerente@example.test', 'Gerente Teste', REDACTED, 'ADMIN', 'cerv-1']);
  assert.deepEqual(out.redactedPositions, [4]);
  assert.doesNotMatch(JSON.stringify(out), /\$2b\$10\$/);
});

test('UPDATE com SET e WHERE qualificado liga cada $n à coluna', () => {
  const sql = 'UPDATE "public"."Usuario" SET "senhaHash" = $1, "passwordChangedAt" = $2, "nome" = $3 '
    + 'WHERE ("public"."Usuario"."id" = $4 AND 1=1) RETURNING "public"."Usuario"."id"';
  const map = columnsForPlaceholders(sql);
  assert.equal(map.get(1), 'senhaHash');
  assert.equal(map.get(3), 'nome');
  assert.equal(map.get(4), 'id');

  const out = redactSqlParams(sql, [FAKE_BCRYPT, '2026-12-02T10:00:00.000Z', 'Novo Nome', 'usr-1']);
  assert.equal(out.values[0], REDACTED);
  assert.equal(out.values[2], 'Novo Nome');
  assert.equal(out.values[3], 'usr-1');
});

test('createMany com várias tuplas e WHERE IN em coluna sensível', () => {
  const insert = 'INSERT INTO "public"."PasswordResetToken" ("id","tokenHash","usuarioId") VALUES ($1,$2,$3),($4,$5,$6)';
  const out = redactSqlParams(insert, ['a', FAKE_TOKEN_HASH, 'u1', 'b', FAKE_TOKEN_HASH, 'u2']);
  assert.deepEqual(out.values, ['a', REDACTED, 'u1', 'b', REDACTED, 'u2']);

  const select = 'SELECT "id" FROM "public"."PasswordResetToken" WHERE "public"."PasswordResetToken"."tokenHash" IN ($1,$2) OFFSET $3';
  assert.deepEqual(redactSqlParams(select, [FAKE_TOKEN_HASH, FAKE_TOKEN_HASH, 0]).values, [REDACTED, REDACTED, 0]);
});

test('fail-closed: comando cita coluna sensível e um $n não foi ligado a coluna', () => {
  const sql = 'SELECT "senhaHash" FROM "public"."Usuario" WHERE lower(email) = lower($1)';
  const out = redactSqlParams(sql, ['gerente@example.test']);
  assert.deepEqual(out.values, [REDACTED]);
  assert.deepEqual(out.redactedPositions, [1]);
});

test('K05: valor sensível como parâmetro some do documento inteiro, inclusive de db.query', () => {
  const sql = 'INSERT INTO "public"."Usuario" ("id","senhaHash") VALUES ($1,$2)';
  const formatted = formatSqlForAudit(sql, JSON.stringify(['usr-1', FAKE_BCRYPT]));
  assert.deepEqual(JSON.parse(formatted.params), ['usr-1', REDACTED]);
  assert.deepEqual(formatted.redactedPositions, [2]);
  assert.doesNotMatch(JSON.stringify(formatted), /\$2b\$10\$/);
});

test('K17: literal sensível embutido no texto do comando', () => {
  const update = redactSqlLiterals('UPDATE "Usuario" SET "senhaHash" = \'abc\'\'def\', "nome" = \'Ana\' WHERE "id" = \'u1\'');
  assert.equal(update.literalsRedacted, true);
  assert.equal(update.text, `UPDATE "Usuario" SET "senhaHash" = ${REDACTED_LITERAL}, "nome" = 'Ana' WHERE "id" = 'u1'`);

  const insert = redactSqlLiterals('INSERT INTO "public"."Usuario" ("id","senhaHash") VALUES (\'u1\',\'segredo, com virgula\'),(\'u2\',\'outro\')');
  assert.equal(insert.text, `INSERT INTO "public"."Usuario" ("id","senhaHash") VALUES ('u1',${REDACTED_LITERAL}),('u2',${REDACTED_LITERAL})`);

  const formatted = formatSqlForAudit('SELECT 1 FROM "Usuario" WHERE "senhaHash" = \'x\'', '[]');
  assert.equal(formatted.statementState, 'literals_redacted');
  assert.doesNotMatch(formatted.statement, /'x'/);
});

test('comando sem coluna sensível fica intacto', () => {
  const sql = 'INSERT INTO "public"."ItemComanda" ("id","nome","quantidade") VALUES ($1,$2,$3)';
  const formatted = formatSqlForAudit(sql, JSON.stringify(['it-1', 'BATATA FRITA 250g', 2]));
  assert.deepEqual(JSON.parse(formatted.params), ['it-1', 'BATATA FRITA 250g', 2]);
  assert.equal(formatted.statementState, 'complete');
  assert.deepEqual(formatted.redactedPositions, []);
});

test('valor com cara de credencial sai mesmo em coluna neutra; JSON em parâmetro passa pela política de chaves', () => {
  const sql = 'UPDATE "public"."Config" SET "valor" = $1, "dados" = $2 WHERE "id" = $3';
  const out = redactSqlParams(sql, [FAKE_BCRYPT, JSON.stringify({ host: 'smtp', passEnc: 'cifrado', senha: 'x' }), 'c1']);
  assert.equal(out.values[0], REDACTED);
  assert.deepEqual(JSON.parse(String(out.values[1])), { host: 'smtp', passEnc: REDACTED, senha: REDACTED });
  assert.deepEqual(out.redactedPositions, []);
});

test('parâmetros ilegíveis nunca saem crus', () => {
  const formatted = formatSqlForAudit('INSERT INTO "Usuario" ("senhaHash") VALUES ($1)', `["${FAKE_BCRYPT}"`);
  assert.equal(formatted.params, '[UNPARSEABLE_PARAMS]');
});
