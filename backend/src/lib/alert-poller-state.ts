import fs from 'node:fs';
import path from 'node:path';

const DEFAULT_STATE_FILE = path.join(
  process.cwd(),
  '..',
  'deploy',
  'runtime',
  'alert-poller-state.json',
);

const MAX_PROCESSED_IDS = 2000;
const MAX_DELIVERY_FAILURES = 200;
const MAX_ACTIVE_SINCE = 200;

export type AlertPollerState = {
  lastPollIso: string;
  processedIds: string[];
  lastPollAttemptAt?: string;
  lastSuccessfulPollAt?: string;
  lastPollErrorAt?: string;
  lastPollError?: string;
  lastEventProcessedAt?: string;
  lastDeliveryAttemptAt?: string;
  lastSuccessfulDeliveryAt?: string;
  lastDeliveryErrorAt?: string;
  lastDeliveryError?: string;
  deliveryFailures?: Record<string, number>;
  lastAbandonedAlertId?: string;
  lastAbandonedAt?: string;
  /** TAP-209: último batimento da regra monitoramento-ativo (prova de que o Kibana avalia regras). */
  lastHeartbeatAt?: string;
  lastHeartbeatEnv?: string;
  /** Linhas do batimento (JSON): números das últimas 24h para o resumo diário. */
  lastHeartbeatRows?: string;
  /** Dia (America/Sao_Paulo, AAAA-MM-DD) do último resumo diário enviado. */
  lastDigestDate?: string;
  lastDigestAttemptAt?: string;
  /** Quando avisamos que o batimento parou; limpo quando ele volta. */
  heartbeatStaleNotifiedAt?: string;
  /** Modo do Telegram no último ciclo (live | dry-run | off); a troca para live gera um aviso único. */
  lastTelegramMode?: string;
  /** Quando o aviso "Alertas no ar — Telegram ligado" foi entregue. */
  telegramLiveNoticeAt?: string;
  /** Quando cada alerta (regra|alertId) ficou ativo: a mensagem de "normalizado" diz quanto durou. */
  activeSince?: Record<string, string>;
  /** Batimento externo (dead-man switch): último ping aceito, último erro e o que o suspende agora. */
  lastDeadmanPingAt?: string;
  lastDeadmanPingError?: string;
  lastDeadmanPingErrorAt?: string;
  deadmanBlockedBy?: string;
};

const STRING_KEYS = [
  'lastPollAttemptAt', 'lastSuccessfulPollAt', 'lastPollErrorAt', 'lastPollError',
  'lastEventProcessedAt', 'lastDeliveryAttemptAt', 'lastSuccessfulDeliveryAt',
  'lastDeliveryErrorAt', 'lastDeliveryError', 'lastAbandonedAlertId', 'lastAbandonedAt',
  'lastHeartbeatAt', 'lastHeartbeatEnv', 'lastHeartbeatRows', 'lastDigestDate', 'lastDigestAttemptAt',
  'heartbeatStaleNotifiedAt', 'lastTelegramMode', 'telegramLiveNoticeAt',
  'lastDeadmanPingAt', 'lastDeadmanPingError', 'lastDeadmanPingErrorAt', 'deadmanBlockedBy',
] as const;

function stateFilePath(): string {
  const custom = process.env.KIBANA_ALERT_POLL_STATE_FILE?.trim();
  if (custom) return path.isAbsolute(custom) ? custom : path.resolve(process.cwd(), custom);
  return DEFAULT_STATE_FILE;
}

function defaultState(): AlertPollerState {
  const lookbackMs = 2 * 60 * 1000;
  return {
    lastPollIso: new Date(Date.now() - lookbackMs).toISOString(),
    processedIds: [],
  };
}

function trimFailures(value: unknown): Record<string, number> | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter((entry): entry is [string, number] => typeof entry[1] === 'number' && Number.isFinite(entry[1]) && entry[1] > 0)
    .slice(-MAX_DELIVERY_FAILURES);
  return entries.length ? Object.fromEntries(entries) : undefined;
}

function trimActiveSince(value: unknown): Record<string, string> | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter((entry): entry is [string, string] => typeof entry[1] === 'string' && !Number.isNaN(Date.parse(entry[1])))
    .slice(-MAX_ACTIVE_SINCE);
  return entries.length ? Object.fromEntries(entries) : undefined;
}

export function loadAlertPollerState(): AlertPollerState {
  const file = stateFilePath();
  try {
    if (!fs.existsSync(file)) return defaultState();
    const raw = JSON.parse(fs.readFileSync(file, 'utf8')) as Partial<AlertPollerState>;
    if (!raw.lastPollIso || typeof raw.lastPollIso !== 'string') return defaultState();
    const ids = Array.isArray(raw.processedIds)
      ? raw.processedIds.filter((id): id is string => typeof id === 'string')
      : [];
    const state: AlertPollerState = { lastPollIso: raw.lastPollIso, processedIds: ids.slice(-MAX_PROCESSED_IDS) };
    for (const key of STRING_KEYS) {
      if (typeof raw[key] === 'string') state[key] = raw[key];
    }
    const failures = trimFailures(raw.deliveryFailures);
    if (failures) state.deliveryFailures = failures;
    const since = trimActiveSince(raw.activeSince);
    if (since) state.activeSince = since;
    return state;
  } catch {
    return defaultState();
  }
}

export function saveAlertPollerState(state: AlertPollerState): void {
  const file = stateFilePath();
  const dir = path.dirname(file);
  fs.mkdirSync(dir, { recursive: true });
  const trimmed: AlertPollerState = {
    lastPollIso: state.lastPollIso,
    processedIds: state.processedIds.slice(-MAX_PROCESSED_IDS),
  };
  for (const key of STRING_KEYS) {
    if (state[key]) trimmed[key] = state[key];
  }
  const failures = trimFailures(state.deliveryFailures);
  if (failures) trimmed.deliveryFailures = failures;
  const since = trimActiveSince(state.activeSince);
  if (since) trimmed.activeSince = since;
  const temp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temp, JSON.stringify(trimmed, null, 2), 'utf8');
  fs.renameSync(temp, file);
}

/** Error text is operational context, never a place for credentials or headers. */
export function summarizeAlertPollerError(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error);
  return raw
    .replace(/(api[_-]?key|authorization|password|token)\s*[:=]\s*[^\s;,]+/gi, '$1=REDACTED')
    .replace(/https?:\/\/[^\s@]+@/gi, 'URL_REDACTED@')
    .replace(/\s+/g, ' ')
    .slice(0, 300) || 'Erro desconhecido';
}

export function markAlertProcessed(state: AlertPollerState, alertId: string): AlertPollerState {
  if (!alertId || state.processedIds.includes(alertId)) return state;
  const processedIds = [...state.processedIds, alertId].slice(-MAX_PROCESSED_IDS);
  return { ...state, processedIds };
}

export function isAlertProcessed(state: AlertPollerState, alertId: string | undefined): boolean {
  if (!alertId) return false;
  return state.processedIds.includes(alertId);
}

export function recordDeliveryFailure(state: AlertPollerState, alertId: string): { state: AlertPollerState; attempts: number } {
  const attempts = (state.deliveryFailures?.[alertId] ?? 0) + 1;
  return { state: { ...state, deliveryFailures: { ...(state.deliveryFailures ?? {}), [alertId]: attempts } }, attempts };
}

export function clearDeliveryFailure(state: AlertPollerState, alertId: string): AlertPollerState {
  if (!state.deliveryFailures?.[alertId]) return state;
  const rest = { ...state.deliveryFailures };
  delete rest[alertId];
  return { ...state, deliveryFailures: Object.keys(rest).length ? rest : undefined };
}

/** Chave do alerta para medir a duração: a mesma regra pode ter vários alertas (uma linha por bar). */
export function activeKey(src: Record<string, unknown>): string {
  const rule = typeof src.ruleName === 'string' ? src.ruleName : 'regra';
  const id = typeof src.alertId === 'string' ? src.alertId : '';
  return `${rule}|${id}`;
}

/**
 * Registra o início de um alerta ativo ou devolve (e esquece) quando ele começou, no "recuperado".
 * Fato pontual (sem "recuperado") nunca fica guardado além do limite de entradas.
 */
export function trackActiveSince(
  state: AlertPollerState,
  src: Record<string, unknown>,
  ts: string,
): { state: AlertPollerState; activeSince?: string } {
  const key = activeKey(src);
  const since = { ...(state.activeSince ?? {}) };
  const recovered = String(src.alertState ?? '').toLowerCase() === 'recovered';
  if (recovered) {
    const started = since[key];
    delete since[key];
    return { state: { ...state, activeSince: since }, activeSince: started };
  }
  if (!since[key]) since[key] = ts;
  return { state: { ...state, activeSince: since } };
}
