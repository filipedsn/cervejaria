import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { getAlertPollerHealth, pollOnce, startKibanaAlertPoller, stopKibanaAlertPoller } from './kibana-alert-poller.js';
import { loadAlertPollerState, saveAlertPollerState, summarizeAlertPollerError } from './alert-poller-state.js';

test('poller persists successful empty polls, errors and sanitized semantic health', async () => {
  const stateFile = path.join(os.tmpdir(), `alert-poller-test-${process.pid}-${Date.now()}.json`);
  const previousFile = process.env.KIBANA_ALERT_POLL_STATE_FILE;
  const previousUrl = process.env.KIBANA_ALERT_ES_URL;
  const originalFetch = globalThis.fetch;
  process.env.KIBANA_ALERT_POLL_STATE_FILE = stateFile;
  process.env.KIBANA_ALERT_ES_URL = 'http://poller-test.invalid';
  const log = { warn() {}, info() {} };
  try {
    globalThis.fetch = async () => new Response(JSON.stringify({ hits: { hits: [] } }), { status: 200 });
    await pollOnce(log);
    let state = loadAlertPollerState();
    assert.ok(state.lastPollAttemptAt);
    assert.ok(state.lastSuccessfulPollAt);
    assert.equal(getAlertPollerHealth().status, 'healthy');

    globalThis.fetch = async () => new Response('', { status: 503 });
    await pollOnce(log);
    state = loadAlertPollerState();
    assert.equal(state.lastPollError, 'Elasticsearch HTTP 503');
    assert.equal(getAlertPollerHealth().status, 'degraded');

    assert.doesNotMatch(summarizeAlertPollerError('Authorization=secret-token'), /secret-token/);
  } finally {
    globalThis.fetch = originalFetch;
    if (previousFile === undefined) delete process.env.KIBANA_ALERT_POLL_STATE_FILE; else process.env.KIBANA_ALERT_POLL_STATE_FILE = previousFile;
    if (previousUrl === undefined) delete process.env.KIBANA_ALERT_ES_URL; else process.env.KIBANA_ALERT_ES_URL = previousUrl;
    fs.rmSync(stateFile, { force: true });
  }
});

test('poller processes an event and records mocked delivery success or failure', async () => {
  const stateFile = path.join(os.tmpdir(), `alert-poller-event-test-${process.pid}-${Date.now()}.json`);
  const previousFile = process.env.KIBANA_ALERT_POLL_STATE_FILE;
  const previousUrl = process.env.KIBANA_ALERT_ES_URL;
  const originalFetch = globalThis.fetch;
  process.env.KIBANA_ALERT_POLL_STATE_FILE = stateFile;
  process.env.KIBANA_ALERT_ES_URL = 'http://poller-test.invalid';
  const log = { warn() {}, info() {} };
  const clock = () => new Date('2030-01-01T00:00:00.000Z');
  const event = { _id: 'event-1', _source: { ruleId: 'test-rule', ruleName: 'Test Alert', environment: 'DEV', alertState: 'active', '@timestamp': '2029-12-31T23:59:59.000Z' } };
  try {
    let deliveries = 0;
    globalThis.fetch = async () => new Response(JSON.stringify({ hits: { hits: [event] } }), { status: 200 });
    await pollOnce(log, { now: clock, notify: async () => { deliveries++; return { sent: true, channels: { email: true } }; } });
    let state = loadAlertPollerState();
    assert.equal(deliveries, 1);
    assert.equal(state.processedIds.includes('event-1'), true);
    assert.equal(state.lastEventProcessedAt, clock().toISOString());
    assert.equal(state.lastSuccessfulDeliveryAt, clock().toISOString());

    await pollOnce(log, { now: clock, notify: async () => { deliveries++; return { sent: true }; } });
    assert.equal(deliveries, 1, 'processed event is not delivered again');

    fs.rmSync(stateFile, { force: true });
    globalThis.fetch = async () => new Response(JSON.stringify({ hits: { hits: [event] } }), { status: 200 });
    await pollOnce(log, { now: clock, notify: async () => { throw new Error('Authorization=mock-secret'); } });
    state = loadAlertPollerState();
    assert.equal(state.lastSuccessfulPollAt, clock().toISOString());
    assert.equal(state.lastSuccessfulDeliveryAt, undefined);
    assert.equal(state.lastDeliveryErrorAt, clock().toISOString());
    assert.doesNotMatch(state.lastDeliveryError ?? '', /mock-secret/);

    await pollOnce(log, { now: clock, notify: async () => ({ sent: true, channels: { email: true } }) });
    state = loadAlertPollerState();
    assert.equal(state.lastSuccessfulDeliveryAt, clock().toISOString());
    assert.equal(state.lastDeliveryError, undefined);
  } finally {
    globalThis.fetch = originalFetch;
    if (previousFile === undefined) delete process.env.KIBANA_ALERT_POLL_STATE_FILE; else process.env.KIBANA_ALERT_POLL_STATE_FILE = previousFile;
    if (previousUrl === undefined) delete process.env.KIBANA_ALERT_ES_URL; else process.env.KIBANA_ALERT_ES_URL = previousUrl;
    fs.rmSync(stateFile, { force: true });
  }
});

test('health distinguishes a historical 404 from a live failure and never exposes endpoint credentials', () => {
  const stateFile = path.join(os.tmpdir(), `alert-poller-historical-${process.pid}-${Date.now()}.json`);
  const names = ['KIBANA_ALERT_POLL_STATE_FILE', 'KIBANA_ALERT_ES_URL', 'KIBANA_ALERT_ES_API_KEY'] as const;
  const previous = names.map((name) => process.env[name]);
  try {
    process.env.KIBANA_ALERT_POLL_STATE_FILE = stateFile;
    process.env.KIBANA_ALERT_ES_URL = 'https://synthetic-user:synthetic-pass@example.invalid/private-path?token=synthetic-query';
    process.env.KIBANA_ALERT_ES_API_KEY = 'synthetic-api-key';
    saveAlertPollerState({ lastPollIso: '2020-01-01T00:00:00Z', processedIds: [], lastPollAttemptAt: '2020-01-01T00:00:00Z', lastPollErrorAt: '2020-01-01T00:00:00Z', lastPollError: 'Elasticsearch HTTP 404' });
    const health = getAlertPollerHealth(Date.parse('2030-01-01T00:00:00Z'));
    assert.equal(health.elasticsearch, 'unknown');
    assert.equal(health.lastPollError, 'Elasticsearch HTTP 404');
    assert.equal(health.lastPollErrorIsHistorical, true);
    assert.equal(health.pollingActive, false);
    assert.equal(health.authentication, 'api-key');
    assert.deepEqual(health.target, { origin: 'https://example.invalid', customPath: true, queryPresent: true, index: 'quiver-tap-alert-events' });
    assert.doesNotMatch(JSON.stringify(health), /synthetic-(?:user|pass|query|api-key)|private-path/);
  } finally {
    names.forEach((name, i) => { if (previous[i] === undefined) delete process.env[name]; else process.env[name] = previous[i]; });
    fs.rmSync(stateFile, { force: true });
  }
});

test('health reports the actual loop lifecycle while all transport is isolated', async () => {
  const stateFile = path.join(os.tmpdir(), `alert-poller-loop-${process.pid}-${Date.now()}.json`);
  const names = ['KIBANA_ALERT_POLL_STATE_FILE', 'KIBANA_ALERT_POLL_ENABLED', 'OBS_ALERT_EMAIL_TO', 'OBS_ALERT_TELEGRAM_BOT_TOKEN', 'OBS_ALERT_TELEGRAM_CHAT_ID'] as const;
  const previous = names.map((name) => process.env[name]);
  const originalFetch = globalThis.fetch;
  const log = { warn() {}, info() {} };
  try {
    process.env.KIBANA_ALERT_POLL_STATE_FILE = stateFile;
    process.env.KIBANA_ALERT_POLL_ENABLED = 'false';
    process.env.OBS_ALERT_EMAIL_TO = 'synthetic@example.invalid';
    delete process.env.OBS_ALERT_TELEGRAM_BOT_TOKEN;
    delete process.env.OBS_ALERT_TELEGRAM_CHAT_ID;
    globalThis.fetch = async () => new Response(JSON.stringify({ hits: { hits: [] } }), { status: 200 });
    startKibanaAlertPoller(log, 'worker');
    assert.equal(getAlertPollerHealth().pollingActive, false);
    process.env.KIBANA_ALERT_POLL_ENABLED = 'true';
    startKibanaAlertPoller(log, 'worker');
    await new Promise<void>((resolve) => setImmediate(resolve));
    assert.equal(getAlertPollerHealth().pollingActive, true);
    assert.deepEqual(getAlertPollerHealth().notifyChannels, ['email']);
    stopKibanaAlertPoller();
    assert.equal(getAlertPollerHealth().pollingActive, false);
  } finally {
    stopKibanaAlertPoller();
    globalThis.fetch = originalFetch;
    names.forEach((name, i) => { if (previous[i] === undefined) delete process.env[name]; else process.env[name] = previous[i]; });
    fs.rmSync(stateFile, { force: true });
  }
});

test('falha de envio nao avanca o cursor e o alerta e reentregue no ciclo seguinte', async () => {
  const stateFile = path.join(os.tmpdir(), `alert-poller-retry-test-${process.pid}-${Date.now()}.json`);
  const previousFile = process.env.KIBANA_ALERT_POLL_STATE_FILE;
  const previousUrl = process.env.KIBANA_ALERT_ES_URL;
  const originalFetch = globalThis.fetch;
  process.env.KIBANA_ALERT_POLL_STATE_FILE = stateFile;
  process.env.KIBANA_ALERT_ES_URL = 'http://poller-test.invalid';
  const log = { warn() {}, info() {} };
  const clock = () => new Date('2030-01-01T00:00:00.000Z');
  const alertA = { _id: 'alert-a', _source: { ruleName: 'A', alertState: 'active', '@timestamp': '2029-12-31T23:59:00.000Z' } };
  const alertB = { _id: 'alert-b', _source: { ruleName: 'B', alertState: 'active', '@timestamp': '2029-12-31T23:59:30.000Z' } };
  try {
    globalThis.fetch = async (input: string | URL | Request) => String(input).includes('/_update/')
      ? new Response('{}', { status: 200 })
      : new Response(JSON.stringify({ hits: { hits: [alertA, alertB] } }), { status: 200 });
    const delivered: string[] = [];
    await pollOnce(log, { now: clock, notify: async (_body, alertId) => {
      if (alertId === 'alert-a') throw new Error('telegram fora');
      delivered.push(String(alertId));
      return { sent: true };
    } });
    let state = loadAlertPollerState();
    assert.ok(state.lastPollIso <= alertA._source['@timestamp'], 'cursor nao passa do alerta com falha');
    assert.equal(state.deliveryFailures?.['alert-a'], 1);
    assert.equal(state.processedIds.includes('alert-b'), true);
    assert.equal(getAlertPollerHealth(clock().getTime()).pendingRetries, 1);

    await pollOnce(log, { now: clock, notify: async (_body, alertId) => {
      delivered.push(String(alertId));
      return { sent: true };
    } });
    state = loadAlertPollerState();
    assert.deepEqual(delivered, ['alert-b', 'alert-a']);
    assert.equal(state.processedIds.includes('alert-a'), true);
    assert.equal(state.deliveryFailures, undefined);
    assert.equal(state.lastPollIso, alertB._source['@timestamp']);
  } finally {
    globalThis.fetch = originalFetch;
    if (previousFile === undefined) delete process.env.KIBANA_ALERT_POLL_STATE_FILE; else process.env.KIBANA_ALERT_POLL_STATE_FILE = previousFile;
    if (previousUrl === undefined) delete process.env.KIBANA_ALERT_ES_URL; else process.env.KIBANA_ALERT_ES_URL = previousUrl;
    fs.rmSync(stateFile, { force: true });
  }
});

test('alerta e descartado apos 10 falhas e deixa de bloquear o cursor', async () => {
  const stateFile = path.join(os.tmpdir(), `alert-poller-abandon-test-${process.pid}-${Date.now()}.json`);
  const previousFile = process.env.KIBANA_ALERT_POLL_STATE_FILE;
  const previousUrl = process.env.KIBANA_ALERT_ES_URL;
  const originalFetch = globalThis.fetch;
  process.env.KIBANA_ALERT_POLL_STATE_FILE = stateFile;
  process.env.KIBANA_ALERT_ES_URL = 'http://poller-test.invalid';
  const log = { warn() {}, info() {} };
  const clock = () => new Date('2030-01-01T00:00:00.000Z');
  const alertA = { _id: 'alert-a', _source: { ruleName: 'A', alertState: 'active', '@timestamp': '2029-12-31T23:59:00.000Z' } };
  try {
    globalThis.fetch = async (input: string | URL | Request) => String(input).includes('/_update/')
      ? new Response('{}', { status: 200 })
      : new Response(JSON.stringify({ hits: { hits: [alertA] } }), { status: 200 });
    let attempts = 0;
    for (let i = 0; i < 10; i += 1) {
      await pollOnce(log, { now: clock, notify: async () => { attempts += 1; throw new Error('telegram fora'); } });
    }
    const state = loadAlertPollerState();
    assert.equal(attempts, 10);
    assert.equal(state.processedIds.includes('alert-a'), true);
    assert.equal(state.lastAbandonedAlertId, 'alert-a');
    assert.equal(state.lastPollIso, alertA._source['@timestamp']);
    assert.equal(getAlertPollerHealth(clock().getTime()).pendingRetries, 0);
  } finally {
    globalThis.fetch = originalFetch;
    if (previousFile === undefined) delete process.env.KIBANA_ALERT_POLL_STATE_FILE; else process.env.KIBANA_ALERT_POLL_STATE_FILE = previousFile;
    if (previousUrl === undefined) delete process.env.KIBANA_ALERT_ES_URL; else process.env.KIBANA_ALERT_ES_URL = previousUrl;
    fs.rmSync(stateFile, { force: true });
  }
});

test('deliveryOf separa entregue, modo de teste, duplicado e não enviado', async () => {
  const { deliveryOf } = await import('./kibana-alert-poller.js');
  assert.equal(deliveryOf({ sent: true, channels: { telegram: true } }), 'sent');
  assert.equal(deliveryOf({ sent: true, channels: { telegram: true }, telegramDryRun: true }), 'dry-run');
  assert.equal(deliveryOf({ sent: true, channels: { telegram: true, email: true }, telegramDryRun: true }), 'sent', 'e-mail entregue conta como entrega');
  assert.equal(deliveryOf({ sent: false, deduped: true }), 'deduped');
  assert.equal(deliveryOf({ sent: false }), 'not-sent');
});

function withTelegramEnv(dryRun: string | undefined, nodeEnv: string | undefined) {
  const names = ['KIBANA_ALERT_POLL_STATE_FILE', 'KIBANA_ALERT_ES_URL', 'OBS_ALERT_TELEGRAM_BOT_TOKEN', 'OBS_ALERT_TELEGRAM_CHAT_ID', 'OBS_ALERT_TELEGRAM_DRY_RUN', 'OBS_ALERT_EMAIL_TO', 'NODE_ENV', 'RELEASE_SHA'] as const;
  const previous = names.map((name) => process.env[name]);
  const stateFile = path.join(os.tmpdir(), `alert-poller-telegram-${process.pid}-${Date.now()}-${Math.random()}.json`);
  process.env.KIBANA_ALERT_POLL_STATE_FILE = stateFile;
  process.env.KIBANA_ALERT_ES_URL = 'http://poller-test.invalid';
  process.env.OBS_ALERT_TELEGRAM_BOT_TOKEN = 'synthetic-token';
  process.env.OBS_ALERT_TELEGRAM_CHAT_ID = 'synthetic-chat';
  if (dryRun === undefined) delete process.env.OBS_ALERT_TELEGRAM_DRY_RUN; else process.env.OBS_ALERT_TELEGRAM_DRY_RUN = dryRun;
  if (nodeEnv === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = nodeEnv;
  delete process.env.OBS_ALERT_EMAIL_TO;
  process.env.RELEASE_SHA = 'abcdef0123456789abcdef0123456789abcdef01';
  return () => {
    names.forEach((name, i) => { if (previous[i] === undefined) delete process.env[name]; else process.env[name] = previous[i]; });
    fs.rmSync(stateFile, { force: true });
  };
}

test('Telegram em modo de teste em produção: health degradado e evento marcado delivery=dry-run, sem aviso de ligado', async () => {
  const restore = withTelegramEnv('true', 'production');
  const originalFetch = globalThis.fetch;
  const updates: unknown[] = [];
  const sent: string[] = [];
  const event = { _id: 'dry-1', _source: { ruleName: 'quiver-tap-caixa-movimento-prd', alertState: 'active', '@timestamp': '2029-12-31T23:59:00.000Z' } };
  try {
    globalThis.fetch = async (input: string | URL | Request, init?: RequestInit) => {
      if (String(input).includes('/_update/')) { updates.push(JSON.parse(String(init?.body))); return new Response('{}', { status: 200 }); }
      return new Response(JSON.stringify({ hits: { hits: [event] } }), { status: 200 });
    };
    await pollOnce({ warn() {}, info() {} }, {
      now: () => new Date('2030-01-01T00:00:00.000Z'),
      notify: async () => ({ sent: true, channels: { telegram: true }, telegramDryRun: true }),
      sendText: async (text) => { sent.push(text); },
      fetchAlertCounts: async () => [],
    });
    await new Promise<void>((resolve) => setImmediate(resolve));
    assert.deepEqual((updates[0] as { doc: { delivery: string } }).doc.delivery, 'dry-run');
    assert.equal(sent.filter((t) => /Telegram ligado/.test(t)).length, 0);
    const health = getAlertPollerHealth(Date.parse('2030-01-01T00:00:10.000Z'));
    assert.equal(health.telegramMode, 'dry-run');
    assert.equal(health.status, 'degraded');
    assert.equal(loadAlertPollerState().lastTelegramMode, 'dry-run');
  } finally {
    globalThis.fetch = originalFetch;
    restore();
  }
});

test('Telegram ao vivo: um único aviso "Telegram ligado" e eventos com delivery=sent', async () => {
  const restore = withTelegramEnv(undefined, 'production');
  const originalFetch = globalThis.fetch;
  const updates: unknown[] = [];
  const sent: string[] = [];
  const event = { _id: 'live-1', _source: { ruleName: 'quiver-tap-caixa-movimento-prd', alertState: 'active', '@timestamp': '2029-12-31T23:59:00.000Z' } };
  try {
    saveAlertPollerState({ lastPollIso: '2029-12-31T00:00:00.000Z', processedIds: [], lastTelegramMode: 'dry-run' });
    globalThis.fetch = async (input: string | URL | Request, init?: RequestInit) => {
      if (String(input).includes('/_update/')) { updates.push(JSON.parse(String(init?.body))); return new Response('{}', { status: 200 }); }
      return new Response(JSON.stringify({ hits: { hits: [event] } }), { status: 200 });
    };
    const deps = {
      now: () => new Date('2030-01-01T00:00:00.000Z'),
      notify: async () => ({ sent: true, channels: { telegram: true } }),
      sendText: async (text: string) => { sent.push(text); },
      fetchAlertCounts: async () => [],
    };
    await pollOnce({ warn() {}, info() {} }, deps);
    await pollOnce({ warn() {}, info() {} }, deps);
    await new Promise<void>((resolve) => setImmediate(resolve));
    const avisos = sent.filter((t) => /Telegram ligado/.test(t));
    assert.equal(avisos.length, 1, 'aviso só na troca para live');
    assert.match(avisos[0]!, /Produção · versão abcdef01/);
    assert.equal((updates[0] as { doc: { delivery: string } }).doc.delivery, 'sent');
    const state = loadAlertPollerState();
    assert.equal(state.lastTelegramMode, 'live');
    assert.equal(state.telegramLiveNoticeAt, '2030-01-01T00:00:00.000Z');
    assert.equal(getAlertPollerHealth(Date.parse('2030-01-01T00:00:10.000Z')).telegramMode, 'live');
  } finally {
    globalThis.fetch = originalFetch;
    restore();
  }
});

test('falha no aviso "Telegram ligado" tenta de novo no ciclo seguinte', async () => {
  const restore = withTelegramEnv('false', 'production');
  const originalFetch = globalThis.fetch;
  let tentativas = 0;
  try {
    globalThis.fetch = async () => new Response(JSON.stringify({ hits: { hits: [] } }), { status: 200 });
    const deps = {
      now: () => new Date('2030-01-01T00:00:00.000Z'),
      sendText: async (text: string) => { if (/Telegram ligado/.test(text)) { tentativas += 1; if (tentativas === 1) throw new Error('Telegram API: Bad Request'); } },
      fetchAlertCounts: async () => [],
    };
    await pollOnce({ warn() {}, info() {} }, deps);
    assert.notEqual(loadAlertPollerState().lastTelegramMode, 'live');
    await pollOnce({ warn() {}, info() {} }, deps);
    await pollOnce({ warn() {}, info() {} }, deps);
    assert.equal(tentativas, 2);
    assert.equal(loadAlertPollerState().lastTelegramMode, 'live');
  } finally {
    globalThis.fetch = originalFetch;
    restore();
  }
});

test('handleKibanaAlertWebhook em modo de teste devolve telegramDryRun e não chama a API do Telegram', async () => {
  const restore = withTelegramEnv('true', 'test');
  const originalFetch = globalThis.fetch;
  const originalLog = console.log;
  const chamadas: string[] = [];
  try {
    globalThis.fetch = async (input: string | URL | Request) => { chamadas.push(String(input)); return new Response('{}', { status: 500 }); };
    console.log = () => {};
    const { handleKibanaAlertWebhook } = await import('./kibana-alert-email.js');
    const result = await handleKibanaAlertWebhook({ ruleName: 'quiver-tap-caixa-movimento-prd', alertState: 'active', reason: 'teste' }, `dry-webhook-${Date.now()}`);
    assert.equal(result.telegramDryRun, true);
    assert.equal(chamadas.some((u) => u.includes('api.telegram.org')), false);
  } finally {
    console.log = originalLog;
    globalThis.fetch = originalFetch;
    restore();
  }
});
