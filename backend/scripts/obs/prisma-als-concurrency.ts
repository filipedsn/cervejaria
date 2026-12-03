/**
 * TAP-209 P0-2 — critério 5 da especificação funcional: o contexto da ação
 * (AsyncLocalStorage) chega ao evento `query` do Prisma sob concorrência?
 * Só leitura (SELECT $1). Uso: DATABASE_URL=... tsx scripts/obs/prisma-als-concurrency.ts
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import { PrismaClient } from '@prisma/client';

const als = new AsyncLocalStorage<{ action: number; tenant: string }>();
const client = new PrismaClient({ log: [{ emit: 'event', level: 'query' }] });
type Q = { query: string; params: string };
const rows: Array<{ action: number | undefined; tenant: string | undefined; param: number | undefined }> = [];
(client as unknown as { $on(e: 'query', cb: (e: Q) => void): void }).$on('query', (e) => {
  const m = /^\[(\d+)/.exec(e.params);
  if (!/SELECT \$1/.test(e.query)) return;
  const store = als.getStore();
  rows.push({ action: store?.action, tenant: store?.tenant, param: m ? Number(m[1]) : undefined });
});

const ACTIONS = 20;
const PER_ACTION = 5;
await client.$connect();
await Promise.all(Array.from({ length: ACTIONS }, (_, i) => als.run({ action: i, tenant: i % 2 ? 'A' : 'B' }, async () => {
  for (let k = 0; k < PER_ACTION; k += 1) {
    await new Promise((r) => setTimeout(r, Math.random() * 15));
    if (k % 2) await client.$transaction(async (tx) => { await tx.$queryRawUnsafe('SELECT $1::int AS i', i); });
    else await client.$queryRawUnsafe('SELECT $1::int AS i', i);
  }
})));
await client.$disconnect();

const total = rows.length;
const noContext = rows.filter((r) => r.action === undefined).length;
const wrong = rows.filter((r) => r.action !== undefined && r.action !== r.param).length;
const ok = total - noContext - wrong;
console.log(JSON.stringify({ expected: ACTIONS * PER_ACTION, total, ok, noContext, wrong }));
process.exit(ok === ACTIONS * PER_ACTION ? 0 : 1);
