import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { assertSeedPermitido, resolverSenhaAdminSeed, SeedRecusadoError } from './seed-policy.js';

const local = 'postgresql://user:pass@localhost:5434/cervejaria_dev';

test('seed recusa NODE_ENV=production mesmo com banco local', () => {
  assert.throws(() => assertSeedPermitido({ NODE_ENV: 'production', DATABASE_URL: local }), SeedRecusadoError);
});

test('seed recusa banco que não é local', () => {
  assert.throws(() => assertSeedPermitido({ NODE_ENV: 'development', DATABASE_URL: 'postgresql://u:p@db.exemplo.com:5432/cervejaria' }), SeedRecusadoError);
  assert.throws(() => assertSeedPermitido({ NODE_ENV: 'development', DATABASE_URL: 'postgresql://u:p@postgres:5432/cervejaria' }), SeedRecusadoError);
  assert.throws(() => assertSeedPermitido({ NODE_ENV: 'development' }), SeedRecusadoError);
});

test('seed aceita banco local em desenvolvimento', () => {
  assert.doesNotThrow(() => assertSeedPermitido({ NODE_ENV: 'development', DATABASE_URL: local }));
  assert.doesNotThrow(() => assertSeedPermitido({ NODE_ENV: 'development', DATABASE_URL: 'postgresql://u:p@127.0.0.1:5432/cervejaria' }));
});

test('senha do admin vem de SEED_ADMIN_PASSWORD ou é gerada', () => {
  assert.deepEqual(resolverSenhaAdminSeed({ SEED_ADMIN_PASSWORD: 'uma-senha-local-longa' }), { senha: 'uma-senha-local-longa', gerada: false });
  const a = resolverSenhaAdminSeed({});
  const b = resolverSenhaAdminSeed({});
  assert.equal(a.gerada, true);
  assert.ok(a.senha.length >= 20);
  assert.notEqual(a.senha, b.senha);
  assert.throws(() => resolverSenhaAdminSeed({ SEED_ADMIN_PASSWORD: 'curta' }), SeedRecusadoError);
});

test('seed não tem senha de admin fixa e não altera admin existente', () => {
  const seed = readFileSync(new URL('../../prisma/seed.ts', import.meta.url), 'utf8');
  assert.match(seed, /assertSeedPermitido\(\)/);
  assert.match(seed, /resolverSenhaAdminSeed\(\)/);
  const adminUpsert = seed.slice(seed.indexOf('SEED_ADMIN_EMAIL },'), seed.indexOf('create:', seed.indexOf('SEED_ADMIN_EMAIL },')));
  assert.match(adminUpsert, /update:\s*\{\s*\}/, 'upsert do admin não pode alterar usuário existente');
});
