import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';

import { loadAlertPollerState, type AlertPollerState } from './alert-poller-state.js';
import { deadmanBlocker, deadmanDue, deadmanIntervalMs, deadmanPingUrl, deadmanTick, pingDeadmanUrl } from './deadman-ping.js';
import { pollOnce } from './kibana-alert-poller.js';

const URL_PING = 'https://hc-ping.example.test/abc-123';
const base = { lastPollIso: '2026-12-06T00:00:00.000Z', processedIds: [] } as AlertPollerState;
const now = new Date('2026-12-06T12:00:00Z');
const quiet = { warn() {} };
const opts = { telegramMode: 'live', production: true };

describe('batimento externo (dead-man switch)', () => {
  it('aceita só https sem credencial na URL', () => {
    assert.equal(deadmanPingUrl({ OBS_DEADMAN_PING_URL: URL_PING }), URL_PING);
    assert.equal(deadmanPingUrl({ OBS_DEADMAN_PING_URL: 'http://hc-ping.example.test/x' }), undefined);
    assert.equal(deadmanPingUrl({ OBS_DEADMAN_PING_URL: 'https://u:p@hc-ping.example.test/x' }), undefined);
    assert.equal(deadmanPingUrl({ OBS_DEADMAN_PING_URL: 'nao-e-url' }), undefined);
    assert.equal(deadmanPingUrl({}), undefined);
  });

  it('intervalo padrão de 5 min e mínimo de 1 min', () => {
    assert.equal(deadmanIntervalMs({}), 300_000);
    assert.equal(deadmanIntervalMs({ OBS_DEADMAN_PING_INTERVAL_MS: '120000' }), 120_000);
    assert.equal(deadmanIntervalMs({ OBS_DEADMAN_PING_INTERVAL_MS: '1000' }), 300_000);
  });

  it('bate de novo só depois do intervalo', () => {
    assert.equal(deadmanDue(now, base, 300_000), true);
    assert.equal(deadmanDue(now, { ...base, lastDeadmanPingAt: '2026-12-06T11:58:00.000Z' }, 300_000), false);
    assert.equal(deadmanDue(now, { ...base, lastDeadmanPingAt: '2026-12-06T11:55:00.000Z' }, 300_000), true);
  });

  it('suspende quando alguma peça da cadeia de alertas falha', () => {
    assert.equal(deadmanBlocker(now, base, opts), undefined);
    assert.equal(deadmanBlocker(now, { ...base, deliveryFailures: { a: 2 } }, opts), 'entrega-pendente');
    assert.equal(deadmanBlocker(now, { ...base, lastHeartbeatAt: '2026-12-06T07:00:00.000Z' }, opts), 'kibana-sem-batimento');
    assert.equal(deadmanBlocker(now, base, { telegramMode: 'dry-run', production: true }), 'telegram-em-teste');
    assert.equal(deadmanBlocker(now, base, { telegramMode: 'dry-run', production: false }), undefined);
  });

  it('sem URL não faz nada', async () => {
    let calls = 0;
    const next = await deadmanTick(base, now, { url: undefined, intervalMs: 300_000, ...opts, ping: async () => { calls++; }, log: quiet });
    assert.equal(calls, 0);
    assert.deepEqual(next, base);
  });

  it('bate, grava a hora e limpa o erro anterior', async () => {
    const pinged: string[] = [];
    const next = await deadmanTick({ ...base, lastDeadmanPingError: 'antigo' }, now, {
      url: URL_PING, intervalMs: 300_000, ...opts, ping: async (u) => { pinged.push(u); }, log: quiet,
    });
    assert.deepEqual(pinged, [URL_PING]);
    assert.equal(next.lastDeadmanPingAt, now.toISOString());
    assert.equal(next.lastDeadmanPingError, undefined);
  });

  it('com entrega pendente não bate e registra o motivo', async () => {
    let calls = 0;
    const next = await deadmanTick({ ...base, deliveryFailures: { a: 1 } }, now, {
      url: URL_PING, intervalMs: 300_000, ...opts, ping: async () => { calls++; }, log: quiet,
    });
    assert.equal(calls, 0);
    assert.equal(next.deadmanBlockedBy, 'entrega-pendente');
  });

  it('falha no ping vira erro no estado, sem lançar e sem a URL', async () => {
    const next = await deadmanTick(base, now, {
      url: URL_PING, intervalMs: 300_000, ...opts, ping: async () => { throw new Error('batimento externo HTTP 503'); }, log: quiet,
    });
    assert.equal(next.lastDeadmanPingAt, undefined);
    assert.equal(next.lastDeadmanPingError, 'batimento externo HTTP 503');
  });

  it('o GET real não expõe a URL no erro', async () => {
    const originalFetch = globalThis.fetch;
    try {
      globalThis.fetch = async () => new Response('', { status: 404 });
      await assert.rejects(pingDeadmanUrl(URL_PING), (err: Error) => err.message === 'batimento externo HTTP 404');
      globalThis.fetch = async () => { throw new TypeError(`fetch failed ${URL_PING}`); };
      await assert.rejects(pingDeadmanUrl(URL_PING), (err: Error) => !err.message.includes('hc-ping') && /sem resposta/.test(err.message));
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('o poller bate depois de ler o Elasticsearch e não bate quando o Elasticsearch falha', async () => {
    const stateFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'deadman-')), 'state.json');
    const saved = { file: process.env.KIBANA_ALERT_POLL_STATE_FILE, url: process.env.KIBANA_ALERT_ES_URL };
    process.env.KIBANA_ALERT_POLL_STATE_FILE = stateFile;
    process.env.KIBANA_ALERT_ES_URL = 'http://127.0.0.1:9';
    const originalFetch = globalThis.fetch;
    const pinged: string[] = [];
    const deps = { deadmanUrl: URL_PING, pingDeadman: async (u: string) => { pinged.push(u); }, sendText: async () => {}, fetchAlertCounts: async () => [] };
    try {
      globalThis.fetch = async () => new Response('erro', { status: 500 });
      await pollOnce({ warn() {}, info() {} }, { ...deps, now: () => new Date('2026-12-06T12:00:00Z') });
      assert.equal(pinged.length, 0, 'Elasticsearch fora: sem batimento');

      globalThis.fetch = async () => new Response(JSON.stringify({ hits: { hits: [] } }), { status: 200 });
      await pollOnce({ warn() {}, info() {} }, { ...deps, now: () => new Date('2026-12-06T12:01:00Z') });
      assert.deepEqual(pinged, [URL_PING]);
      assert.equal(loadAlertPollerState().lastDeadmanPingAt, '2026-12-06T12:01:00.000Z');

      await pollOnce({ warn() {}, info() {} }, { ...deps, now: () => new Date('2026-12-06T12:01:30Z') });
      assert.equal(pinged.length, 1, 'dentro do intervalo: não bate de novo');
    } finally {
      globalThis.fetch = originalFetch;
      if (saved.file === undefined) delete process.env.KIBANA_ALERT_POLL_STATE_FILE; else process.env.KIBANA_ALERT_POLL_STATE_FILE = saved.file;
      if (saved.url === undefined) delete process.env.KIBANA_ALERT_ES_URL; else process.env.KIBANA_ALERT_ES_URL = saved.url;
      fs.rmSync(path.dirname(stateFile), { recursive: true, force: true });
    }
  });
});
