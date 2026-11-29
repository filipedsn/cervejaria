import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { buildWatchHandoff } from '../src/handoff/build.js';
import { HandoffOutbox } from '../src/handoff/store.js';

test('buildWatchHandoff scrubs e-mail and IP from detail', () => {
  const handoff = buildWatchHandoff({
    kind: 'FIRING',
    detectorId: 'error-log-surge',
    environment: 'prd',
    detail: 'falha para user@acme.com em 10.0.0.8',
    eventAt: '2026-11-29T18:00:00.000Z',
    context: {
      routes: [{ route: '/api/comandas/12345/fechar', count: 4 }],
      correlationIds: ['corr-abc-1'],
    },
  });
  assert.equal(handoff.schemaVersion, 1);
  assert.match(handoff.detail, /\[e-mail omitido\]/);
  assert.match(handoff.detail, /\[ip omitido\]/);
  assert.equal(handoff.detail.includes('user@acme.com'), false);
  assert.equal(handoff.context?.routes[0]?.route, '/api/comandas/:id/fechar');
  assert.deepEqual(handoff.context?.correlationIds, ['corr-abc-1']);
});

test('HandoffOutbox writes JSON under handoffs/', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'handoff-'));
  const path = await new HandoffOutbox(dir).write(buildWatchHandoff({
    kind: 'RESOLVED',
    detectorId: 'public-site-down',
    environment: 'prd',
    detail: 'ok',
    eventAt: '2026-11-29T18:05:00.000Z',
  }));
  const names = await readdir(join(dir, 'handoffs'));
  assert.equal(names.length, 1);
  const body = JSON.parse(await readFile(path, 'utf8')) as { kind: string; detectorId: string };
  assert.equal(body.kind, 'RESOLVED');
  assert.equal(body.detectorId, 'public-site-down');
  await rm(dir, { recursive: true, force: true });
});
