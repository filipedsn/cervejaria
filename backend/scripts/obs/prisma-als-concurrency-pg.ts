/**
 * TAP-209 P0-2 — critério 5 da especificação funcional, no caminho de produção:
 * client Prisma sem Rust (`.prisma-capture/client`) + @prisma/adapter-pg +
 * createCapturingPool. 20 ações concorrentes, 5 comandos cada (metade em
 * transação); todo comando precisa cair na própria ação. Só leitura.
 *
 * Uso (DEV): DATABASE_URL=... node --import ../scripts/node24-tsx-host.mjs --import tsx scripts/obs/prisma-als-concurrency-pg.ts
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import { createRequire } from 'node:module';
import { PrismaPg } from '@prisma/adapter-pg';
import { createCapturingPool } from '../../src/lib/db/capturing-pool.js';
import type { CapturedExecution } from '../../src/lib/functional/action-scope.js';

const require = createRequire(import.meta.url);
const { PrismaClient } = require('.prisma-capture/client') as typeof import('@prisma/client');

type Scope = { action: number; tx: number };
const als = new AsyncLocalStorage<Scope>();
const rows: Array<{ scope: Scope | undefined; execution: CapturedExecution }> = [];
const pool = createCapturingPool<Scope>({ connectionString: process.env.DATABASE_URL, max: 5 }, {
  scope: () => als.getStore(),
  nextTx: (scope) => (scope ? (scope.tx += 1) : undefined),
  onExecution: (scope, execution) => rows.push({ scope, execution }),
});
const client = new PrismaClient({ adapter: new PrismaPg(pool) });

const ACTIONS = 20;
const PER_ACTION = 5;
await Promise.all(Array.from({ length: ACTIONS }, (_, i) => als.run({ action: i, tx: 0 }, async () => {
  for (let k = 0; k < PER_ACTION; k += 1) {
    await new Promise((r) => setTimeout(r, Math.random() * 15));
    if (k % 2) await client.$transaction(async (tx) => { await tx.$queryRawUnsafe('SELECT $1::int AS i', i); });
    else await client.$queryRawUnsafe('SELECT $1::int AS i', i);
  }
})));
await client.$disconnect();
await pool.end().catch(() => undefined);

const probe = rows.filter((r) => /SELECT \$1/.test(r.execution.text));
const control = rows.filter((r) => /^\s*(BEGIN|COMMIT|ROLLBACK)/i.test(r.execution.text));
const ok = probe.filter((r) => r.scope?.action === r.execution.values[0]).length;
const summary = {
  expected: ACTIONS * PER_ACTION,
  total: probe.length,
  ok,
  noContext: probe.filter((r) => !r.scope).length,
  wrong: probe.filter((r) => r.scope && r.scope.action !== r.execution.values[0]).length,
  txControl: control.length,
  txControlWithContext: control.filter((r) => r.scope).length,
  txTagged: probe.filter((r) => r.execution.connection === 'transaction' && r.execution.tx).length,
};
console.log(JSON.stringify(summary));
process.exit(ok === ACTIONS * PER_ACTION && summary.txControlWithContext === summary.txControl ? 0 : 1);
