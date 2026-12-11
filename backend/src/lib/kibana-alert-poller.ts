import {
  clearDeliveryFailure,
  isAlertProcessed,
  loadAlertPollerState,
  markAlertProcessed,
  recordDeliveryFailure,
  saveAlertPollerState,
  trackActiveSince,
  summarizeAlertPollerError,
  type AlertPollerState,
} from './alert-poller-state.js';
import { handleKibanaAlertWebhook, isAlertNotifyConfigured, type AlertNotifyResult } from './kibana-alert-email.js';
import { isTelegramAlertConfigured, sendTelegramText, telegramAlertMode, type TelegramAlertMode } from './telegram-alert.js';
import {
  brtParts,
  buildDailyDigest,
  buildHeartbeatBackText,
  buildHeartbeatStaleText,
  buildTelegramLiveText,
  digestDue,
  heartbeatStale,
  isHeartbeatRule,
  type AlertCount,
} from './alert-digest.js';
import { deadmanIntervalMs, deadmanPingUrl, deadmanTick, type DeadmanPing } from './deadman-ping.js';

const DEFAULT_ES_URL = 'http://127.0.0.1:9200';
const DEFAULT_INDEX = 'quiver-tap-alert-events';
const DEFAULT_INTERVAL_MS = 30_000;
/** About five minutes with the default 30s interval. */
const MAX_DELIVERY_ATTEMPTS = 10;

type EsHit = {
  _id?: string;
  _source?: Record<string, unknown>;
};

let timer: ReturnType<typeof setInterval> | null = null;
let polling = false;
let state: AlertPollerState = loadAlertPollerState();

function esUrl(): string {
  return (process.env.KIBANA_ALERT_ES_URL ?? DEFAULT_ES_URL).replace(/\/$/, '');
}

function esIndex(): string {
  return process.env.KIBANA_ALERT_ES_INDEX?.trim() || DEFAULT_INDEX;
}

function esAuthHeaders(): Record<string, string> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const apiKey =
    process.env.KIBANA_ALERT_ES_API_KEY?.trim() ||
    process.env.ELASTIC_API_KEY_ALERT_POLLER?.trim();
  if (apiKey) {
    headers.Authorization = `ApiKey ${apiKey}`;
    return headers;
  }
  const user = process.env.KIBANA_ALERT_ES_USER?.trim() || 'elastic';
  const pass =
    process.env.KIBANA_ALERT_ES_PASSWORD?.trim() || process.env.ELASTIC_PASSWORD?.trim();
  if (pass) {
    headers.Authorization = `Basic ${Buffer.from(`${user}:${pass}`).toString('base64')}`;
  }
  return headers;
}

export function pollIntervalMs(): number {
  const raw = process.env.KIBANA_ALERT_POLL_INTERVAL_MS;
  const n = raw ? parseInt(raw, 10) : DEFAULT_INTERVAL_MS;
  return Number.isFinite(n) && n >= 10_000 ? n : DEFAULT_INTERVAL_MS;
}

/** API só inicia poller se explicitamente habilitado (worker usa processo separado). */
export function pollEnabledInApi(): boolean {
  const flag = process.env.KIBANA_ALERT_POLL_IN_API?.trim().toLowerCase();
  if (flag === 'true' || flag === '1') return isAlertNotifyConfigured();
  return false;
}

/** Worker standalone habilitado quando e-mail ou Telegram estiver configurado. */
export function pollEnabledInWorker(): boolean {
  const flag = process.env.KIBANA_ALERT_POLL_ENABLED?.trim().toLowerCase();
  if (flag === 'false' || flag === '0') return false;
  return isAlertNotifyConfigured();
}

function activeNotifyChannels(): string[] {
  const channels: string[] = [];
  if (process.env.OBS_ALERT_EMAIL_TO?.trim()) channels.push('email');
  if (isTelegramAlertConfigured()) channels.push('telegram');
  return channels;
}

/**
 * Destino do evento, gravado junto com `processed` no índice de eventos. "Processado" não quer dizer
 * "entregue": `dry-run` mostra no Elastic que o Telegram estava em modo de teste e ninguém recebeu.
 */
export type AlertDelivery = 'sent' | 'dry-run' | 'deduped' | 'not-sent' | 'abandoned' | 'heartbeat';

export function deliveryOf(result: AlertNotifyResult): AlertDelivery {
  if (result.deduped) return 'deduped';
  if (!result.sent) return 'not-sent';
  if (result.telegramDryRun && !result.channels?.email) return 'dry-run';
  return 'sent';
}

async function markProcessedInEs(alertId: string, delivery: AlertDelivery): Promise<void> {
  try {
    await fetch(`${esUrl()}/${encodeURIComponent(esIndex())}/_update/${encodeURIComponent(alertId)}`, {
      method: 'POST',
      headers: esAuthHeaders(),
      body: JSON.stringify({
        doc: { processed: true, processedAt: new Date().toISOString(), delivery },
      }),
    });
  } catch {
    // best-effort — estado local é fonte primária
  }
}

export type AlertPollerHealth = {
  status: 'healthy' | 'degraded';
  process: 'up';
  elasticsearch: 'ok' | 'error' | 'unknown';
  pollingActive: boolean;
  pollInFlight: boolean;
  notifyChannels: string[];
  /** live = entrega de verdade; dry-run = só log (em produção deixa o health degradado); off = sem Telegram. */
  telegramMode: TelegramAlertMode;
  authentication: 'api-key' | 'basic' | 'none';
  target: { origin: string | null; customPath: boolean; queryPresent: boolean; index: string };
  lastPollAttemptAt?: string;
  lastSuccessfulPollAt?: string;
  lastPollError?: string;
  lastPollErrorAt?: string;
  lastPollErrorIsHistorical: boolean;
  lastEventProcessedAt?: string;
  lastSuccessfulDeliveryAt?: string;
  lastDeliveryError?: string;
  pendingRetries: number;
  lastAbandonedAlertId?: string;
  lastAbandonedAt?: string;
  stale: boolean;
  /** Batimento externo (dead-man switch). A URL nunca aparece aqui. */
  deadman: { configured: boolean; lastPingAt?: string; lastError?: string; lastErrorAt?: string; blockedBy?: string };
};

/** Three polling intervals tolerate a single delayed request without inventing an SLA. */
export function getAlertPollerHealth(now = Date.now()): AlertPollerHealth {
  state = loadAlertPollerState();
  const lastSuccess = state.lastSuccessfulPollAt ? Date.parse(state.lastSuccessfulPollAt) : NaN;
  const stale = !Number.isFinite(lastSuccess) || now - lastSuccess > pollIntervalMs() * 3;
  const errorAt = state.lastPollErrorAt ? Date.parse(state.lastPollErrorAt) : NaN;
  const errorIsHistorical = Boolean(state.lastPollError && (!Number.isFinite(errorAt) || now - errorAt > pollIntervalMs() * 3));
  const hasRecentError = Boolean(!errorIsHistorical && state.lastPollErrorAt && (!Number.isFinite(lastSuccess) || errorAt >= lastSuccess));
  const pendingRetries = Object.keys(state.deliveryFailures ?? {}).length;
  const telegramMode = telegramAlertMode();
  const silentInProduction = telegramMode === 'dry-run' && process.env.NODE_ENV === 'production';
  let origin: string | null = null;
  let customPath = false;
  let queryPresent = false;
  try {
    const url = new URL(esUrl());
    if (['http:', 'https:'].includes(url.protocol)) origin = url.origin;
    customPath = url.pathname !== '/';
    queryPresent = Boolean(url.search);
  } catch { /* Invalid configuration is metadata, never a place to echo secrets. */ }
  const keyConfigured = Boolean(process.env.KIBANA_ALERT_ES_API_KEY?.trim() || process.env.ELASTIC_API_KEY_ALERT_POLLER?.trim());
  const passwordConfigured = Boolean(process.env.KIBANA_ALERT_ES_PASSWORD?.trim() || process.env.ELASTIC_PASSWORD?.trim());
  return {
    status: stale || hasRecentError || pendingRetries > 0 || silentInProduction ? 'degraded' : 'healthy',
    process: 'up',
    elasticsearch: hasRecentError ? 'error' : !stale && Number.isFinite(lastSuccess) ? 'ok' : 'unknown',
    pollingActive: timer !== null,
    pollInFlight: polling,
    notifyChannels: activeNotifyChannels(),
    telegramMode,
    authentication: keyConfigured ? 'api-key' : passwordConfigured ? 'basic' : 'none',
    target: { origin, customPath, queryPresent, index: esIndex() },
    lastPollAttemptAt: state.lastPollAttemptAt,
    lastSuccessfulPollAt: state.lastSuccessfulPollAt,
    lastPollError: state.lastPollError,
    lastPollErrorAt: state.lastPollErrorAt,
    lastPollErrorIsHistorical: errorIsHistorical,
    lastEventProcessedAt: state.lastEventProcessedAt,
    lastSuccessfulDeliveryAt: state.lastSuccessfulDeliveryAt,
    lastDeliveryError: state.lastDeliveryError,
    pendingRetries,
    lastAbandonedAlertId: state.lastAbandonedAlertId,
    lastAbandonedAt: state.lastAbandonedAt,
    stale,
    deadman: {
      configured: Boolean(deadmanPingUrl()),
      lastPingAt: state.lastDeadmanPingAt,
      lastError: state.lastDeadmanPingError,
      lastErrorAt: state.lastDeadmanPingErrorAt,
      blockedBy: state.deadmanBlockedBy,
    },
  };
}

export type PollOnceDependencies = {
  notify?: (body: unknown, alertId?: string) => Promise<AlertNotifyResult>;
  now?: () => Date;
  /** Texto pronto para o Telegram (resumo diário, batimento parado). */
  sendText?: (text: string) => Promise<void>;
  fetchAlertCounts?: (since: Date) => Promise<AlertCount[] | undefined>;
  /** Batimento externo; nos testes, substitui o GET na URL configurada. */
  pingDeadman?: DeadmanPing;
  deadmanUrl?: string;
};

/** Depois de um ciclo que leu o Elasticsearch: bate no serviço externo se a cadeia de alertas está inteira. */
async function externalHeartbeat(
  log: { warn: (obj: unknown, msg?: string) => void },
  now: Date,
  deps: PollOnceDependencies,
): Promise<void> {
  state = await deadmanTick(state, now, {
    url: deps.deadmanUrl ?? deadmanPingUrl(),
    intervalMs: deadmanIntervalMs(),
    telegramMode: telegramAlertMode(),
    production: process.env.NODE_ENV === 'production',
    ping: deps.pingDeadman,
    log,
  });
}

/** Quantos alertas cada regra disparou desde `since` (lê o próprio índice de eventos). */
async function fetchAlertCountsFromEs(since: Date): Promise<AlertCount[] | undefined> {
  try {
    const res = await fetch(`${esUrl()}/${encodeURIComponent(esIndex())}/_search`, {
      method: 'POST',
      headers: esAuthHeaders(),
      body: JSON.stringify({
        size: 0,
        query: { bool: { filter: [{ range: { '@timestamp': { gte: since.toISOString() } } }, { term: { alertState: 'active' } }] } },
        aggs: { regras: { terms: { field: 'ruleName', size: 50 } } },
      }),
    });
    if (!res.ok) return undefined;
    const data = (await res.json()) as { aggregations?: { regras?: { buckets?: { key: string; doc_count: number }[] } } };
    return (data.aggregations?.regras?.buckets ?? []).map((b) => ({ ruleName: b.key, count: b.doc_count }));
  } catch {
    return undefined;
  }
}

/**
 * TAP-209: batimento parado (>3h) e resumo diário das 9h. Falha aqui nunca derruba o poll:
 * o resumo tenta de novo em 5 min; o aviso de batimento, no próximo ciclo.
 */
async function housekeeping(
  log: { warn: (obj: unknown, msg?: string) => void; info: (obj: unknown, msg?: string) => void },
  now: Date,
  deps: PollOnceDependencies,
): Promise<void> {
  const mode = telegramAlertMode();
  if (!isTelegramAlertConfigured() && !deps.sendText) {
    state = { ...state, lastTelegramMode: mode };
    return;
  }
  const send = deps.sendText ?? sendTelegramText;
  if (mode === 'live' && state.lastTelegramMode !== 'live') {
    // Prova de entrega: um aviso único quando o Telegram passa a entregar. Falhou? tenta no próximo ciclo.
    try {
      const env = state.lastHeartbeatEnv ?? (esIndex().endsWith('-dev') ? 'dev' : 'prd');
      await send(buildTelegramLiveText({ ...state, lastHeartbeatEnv: env }, process.env.RELEASE_SHA));
      state = { ...state, lastTelegramMode: 'live', telegramLiveNoticeAt: now.toISOString() };
      log.info({ telegramMode: mode }, 'Kibana alert poller: aviso "Telegram ligado" enviado');
    } catch (err) {
      log.warn({ err: summarizeAlertPollerError(err) }, 'Kibana alert poller: falha ao avisar que o Telegram ligou; nova tentativa no próximo ciclo');
    }
  } else if (mode !== 'live') {
    state = { ...state, lastTelegramMode: mode };
  }
  if (heartbeatStale(now, state) && !state.heartbeatStaleNotifiedAt) {
    try {
      await send(buildHeartbeatStaleText(now, state));
      state = { ...state, heartbeatStaleNotifiedAt: now.toISOString() };
      log.warn({ lastHeartbeatAt: state.lastHeartbeatAt }, 'Kibana alert poller: batimento do Kibana parado; aviso enviado');
    } catch (err) {
      log.warn({ err: summarizeAlertPollerError(err) }, 'Kibana alert poller: falha ao avisar batimento parado');
    }
  }
  if (digestDue(now, state)) {
    state = { ...state, lastDigestAttemptAt: now.toISOString() };
    try {
      const alertCounts = await (deps.fetchAlertCounts ?? fetchAlertCountsFromEs)(new Date(now.getTime() - 24 * 60 * 60_000));
      await send(buildDailyDigest({ now, state, alertCounts, pendingRetries: Object.keys(state.deliveryFailures ?? {}).length }));
      state = { ...state, lastDigestDate: brtParts(now).date };
      log.info({ date: state.lastDigestDate }, 'Kibana alert poller: resumo diário enviado');
    } catch (err) {
      log.warn({ err: summarizeAlertPollerError(err) }, 'Kibana alert poller: falha ao enviar resumo diário; nova tentativa em 5 min');
    }
  }
}

export async function pollOnce(log: {
  warn: (obj: unknown, msg?: string) => void;
  info: (obj: unknown, msg?: string) => void;
}, dependencies: PollOnceDependencies = {}): Promise<void> {
  if (polling) return;
  polling = true;
  const now = dependencies.now ?? (() => new Date());
  const notify = dependencies.notify ?? handleKibanaAlertWebhook;

  try {
    state = loadAlertPollerState();
    state = { ...state, lastPollAttemptAt: now().toISOString() };

    // gte: an alert that failed delivery keeps the cursor at its timestamp and is read again.
    const res = await fetch(`${esUrl()}/${encodeURIComponent(esIndex())}/_search`, {
      method: 'POST',
      headers: esAuthHeaders(),
      body: JSON.stringify({
        query: {
          bool: {
            must: [{ range: { '@timestamp': { gte: state.lastPollIso } } }],
            must_not: [{ term: { processed: true } }],
          },
        },
        sort: [{ '@timestamp': 'asc' }],
        size: 50,
      }),
    });

    if (!res.ok) {
      const failedAt = now().toISOString();
      state = { ...state, lastPollErrorAt: failedAt, lastPollError: `Elasticsearch HTTP ${res.status}` };
      saveAlertPollerState(state);
      log.warn({ status: res.status, index: esIndex() }, 'Kibana alert poller: falha ao consultar ES');
      return;
    }

    const data = (await res.json()) as { hits?: { hits?: EsHit[] } };
    const hits = data.hits?.hits ?? [];
    state = { ...state, lastSuccessfulPollAt: now().toISOString(), lastPollErrorAt: undefined, lastPollError: undefined };
    if (!hits.length) {
      await housekeeping(log, now(), dependencies);
      await externalHeartbeat(log, now(), dependencies);
      saveAlertPollerState(state);
      return;
    }

    let safeCursor = state.lastPollIso;
    let blocked = false;
    const advance = (ts?: string) => {
      if (!blocked && ts && ts > safeCursor) safeCursor = ts;
    };

    for (const hit of hits) {
      const src = hit._source ?? {};
      const ts = typeof src['@timestamp'] === 'string' ? src['@timestamp'] : undefined;
      if (!hit._id || isAlertProcessed(state, hit._id)) {
        advance(ts);
        continue;
      }
      const alertId = hit._id;

      // Batimento do Kibana: não vai para o Telegram; alimenta o resumo diário e o aviso de parada.
      if (isHeartbeatRule(src.ruleName)) {
        const wasStale = Boolean(state.heartbeatStaleNotifiedAt);
        state = {
          ...state,
          lastHeartbeatAt: ts ?? now().toISOString(),
          lastHeartbeatEnv: typeof src.environment === 'string' ? src.environment : state.lastHeartbeatEnv,
          lastHeartbeatRows: typeof src.rows === 'string' ? src.rows.slice(0, 250_000) : state.lastHeartbeatRows,
          heartbeatStaleNotifiedAt: undefined,
        };
        if (wasStale) {
          try {
            await (dependencies.sendText ?? sendTelegramText)(buildHeartbeatBackText(state));
          } catch (err) {
            log.warn({ err: summarizeAlertPollerError(err) }, 'Kibana alert poller: falha ao avisar volta do batimento');
          }
        }
        state = markAlertProcessed(state, alertId);
        await markProcessedInEs(alertId, 'heartbeat');
        advance(ts);
        continue;
      }

      try {
        state = { ...state, lastDeliveryAttemptAt: now().toISOString() };
        const tracked = trackActiveSince(state, src, ts ?? now().toISOString());
        const result = await notify(tracked.activeSince ? { ...src, activeSince: tracked.activeSince } : src, alertId);
        state = { ...tracked.state, lastDeliveryAttemptAt: state.lastDeliveryAttemptAt };
        const delivery = deliveryOf(result);
        if (delivery === 'dry-run') {
          log.warn(
            { ruleName: src.ruleName ?? src.rule_name, alertId },
            'Alerta Kibana NÃO entregue: Telegram em modo de teste (OBS_ALERT_TELEGRAM_DRY_RUN=true)',
          );
        } else if (result.sent) {
          state = { ...state, lastSuccessfulDeliveryAt: now().toISOString(), lastDeliveryErrorAt: undefined, lastDeliveryError: undefined };
          log.info(
            {
              ruleName: src.ruleName ?? src.rule_name,
              alertId,
              channels: result.channels,
            },
            'Alerta Kibana enviado (poller ES)',
          );
        }
        state = clearDeliveryFailure(markAlertProcessed(state, alertId), alertId);
        state = { ...state, lastEventProcessedAt: now().toISOString() };
        await markProcessedInEs(alertId, delivery);
        advance(ts);
      } catch (err) {
        const msg = summarizeAlertPollerError(err);
        const failed = recordDeliveryFailure(state, alertId);
        state = { ...failed.state, lastDeliveryErrorAt: now().toISOString(), lastDeliveryError: msg };
        if (failed.attempts >= MAX_DELIVERY_ATTEMPTS) {
          state = clearDeliveryFailure(markAlertProcessed(state, alertId), alertId);
          state = { ...state, lastAbandonedAlertId: alertId, lastAbandonedAt: now().toISOString() };
          await markProcessedInEs(alertId, 'abandoned');
          log.warn({ err: msg, alertId, attempts: failed.attempts }, 'Kibana alert poller: alerta DESCARTADO apos tentativas maximas');
          advance(ts);
        } else {
          blocked = true;
          log.warn({ err: msg, alertId, attempts: failed.attempts }, 'Kibana alert poller: falha ao enviar alerta; nova tentativa no proximo ciclo');
        }
      }
    }

    state = { ...state, lastPollIso: safeCursor };
    await housekeeping(log, now(), dependencies);
    await externalHeartbeat(log, now(), dependencies);
    saveAlertPollerState(state);
  } catch (err) {
    const msg = summarizeAlertPollerError(err);
    state = { ...state, lastPollErrorAt: now().toISOString(), lastPollError: msg };
    saveAlertPollerState(state);
    log.warn({ err: msg }, 'Kibana alert poller: erro inesperado');
  } finally {
    polling = false;
  }
}

export function startKibanaAlertPoller(
  log: { warn: (obj: unknown, msg?: string) => void; info: (obj: unknown, msg?: string) => void },
  mode: 'api' | 'worker' = 'api',
): void {
  const enabled = mode === 'worker' ? pollEnabledInWorker() : pollEnabledInApi();
  if (!enabled) return;
  if (timer) return;

  const interval = pollIntervalMs();
  const channels = activeNotifyChannels();
  const telegramMode = telegramAlertMode();
  log.info(
    { index: esIndex(), intervalMs: interval, esUrl: esUrl(), mode, channels, telegramMode, deadman: Boolean(deadmanPingUrl()) },
    'Kibana alert poller iniciado (connector .index → ES → notificação)',
  );
  if (telegramMode === 'dry-run' && process.env.NODE_ENV === 'production') {
    log.warn({ telegramMode }, 'Kibana alert poller: Telegram em modo de teste em produção — alertas serão marcados como processados sem chegar a ninguém');
  }

  void pollOnce(log);
  timer = setInterval(() => {
    void pollOnce(log);
  }, interval);
}

export function stopKibanaAlertPoller(): void {
  if (timer) {
    clearInterval(timer);
    timer = null;
  }
}
