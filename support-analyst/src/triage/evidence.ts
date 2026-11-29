import { normalizeEvent } from '../normalize/index.js';
import type { ElasticsearchSources } from '../sources/index.js';
import type { RawEventDocument } from '../types.js';
import type { AlertHistoryEntry, CorrelatedEvidence, ParsedTelegramAlert } from './types.js';

const DEFAULT_WINDOW_MINUTES = 15;

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined;
}

function stringField(source: Record<string, unknown>, ...keys: string[]): string | undefined {
  for (const key of keys) {
    const value = source[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return undefined;
}

export function alertDocumentToHistory(doc: RawEventDocument): AlertHistoryEntry | undefined {
  const source = asRecord(doc.source);
  if (!source) return undefined;
  const timestamp = stringField(source, '@timestamp');
  if (!timestamp) return undefined;
  return {
    timestamp,
    ruleName: stringField(source, 'ruleName'),
    alertState: stringField(source, 'alertState', 'state'),
    reason: stringField(source, 'reason'),
    environment: stringField(source, 'environment'),
  };
}

function isRecoverState(state?: string): boolean {
  if (!state) return false;
  const lower = state.toLowerCase();
  return lower.includes('recover') || lower.includes('ok') || lower.includes('inactive') || lower === 'resolved';
}

function isActiveState(state?: string): boolean {
  if (!state) return true;
  const lower = state.toLowerCase();
  return lower.includes('active') || lower.includes('firing') || lower.includes('alert') || lower === 'open';
}

export function computeRecoveryMinutes(history: AlertHistoryEntry[], ruleName?: string): number | undefined {
  const filtered = ruleName
    ? history.filter((entry) => (entry.ruleName ?? '').toLowerCase() === ruleName.toLowerCase())
    : history;
  const fires = filtered.filter((entry) => isActiveState(entry.alertState) && !isRecoverState(entry.alertState));
  const recovers = filtered.filter((entry) => isRecoverState(entry.alertState));
  if (fires.length === 0 || recovers.length === 0) return undefined;
  const firstFire = Math.min(...fires.map((entry) => Date.parse(entry.timestamp)));
  const firstRecover = Math.min(...recovers.map((entry) => Date.parse(entry.timestamp)).filter((ms) => ms >= firstFire));
  if (!Number.isFinite(firstFire) || !Number.isFinite(firstRecover)) return undefined;
  return Math.max(0, Math.round((firstRecover - firstFire) / 60_000));
}

export function emptyEvidence(windowMinutes = DEFAULT_WINDOW_MINUTES): CorrelatedEvidence {
  return {
    windowMinutes,
    technicalErrorCount: 0,
    auditFailureCount: 0,
    status5xxCount: 0,
    nearbyApiReadyDown: false,
    nearbyPublicReadyDown: false,
    nearbyPostgresDown: false,
    nearbyEsNotGreen: false,
    sameRuleFires: 0,
    sameRuleRecovers: 0,
  };
}

export function evidenceFromHistory(
  history: AlertHistoryEntry[],
  parsed: ParsedTelegramAlert,
  extras: Partial<CorrelatedEvidence> = {},
): CorrelatedEvidence {
  const rule = parsed.ruleName;
  const same = rule ? history.filter((entry) => (entry.ruleName ?? '').toLowerCase() === rule.toLowerCase()) : history;
  const base = emptyEvidence(extras.windowMinutes ?? DEFAULT_WINDOW_MINUTES);
  return {
    ...base,
    ...extras,
    sameRuleFires: same.filter((entry) => isActiveState(entry.alertState) && !isRecoverState(entry.alertState)).length,
    sameRuleRecovers: same.filter((entry) => isRecoverState(entry.alertState)).length,
    minutesToRecover: extras.minutesToRecover ?? computeRecoveryMinutes(history, rule),
    nearbyApiReadyDown:
      extras.nearbyApiReadyDown ??
      history.some((entry) => (entry.ruleName ?? '').toLowerCase().includes('api-ready-down') && !isRecoverState(entry.alertState)),
    nearbyPublicReadyDown:
      extras.nearbyPublicReadyDown ??
      history.some((entry) => (entry.ruleName ?? '').toLowerCase().includes('public-ready-down') && !isRecoverState(entry.alertState)),
    nearbyPostgresDown:
      extras.nearbyPostgresDown ??
      history.some((entry) => (entry.ruleName ?? '').toLowerCase().includes('postgres') && !isRecoverState(entry.alertState)),
    nearbyEsNotGreen:
      extras.nearbyEsNotGreen ??
      history.some((entry) => (entry.ruleName ?? '').toLowerCase().includes('es-cluster') && !isRecoverState(entry.alertState)),
  };
}

function countNormalizedSignals(docs: RawEventDocument[]): { technicalErrors: number; auditFailures: number; status5xx: number } {
  let technicalErrors = 0;
  let auditFailures = 0;
  let status5xx = 0;
  for (const doc of docs) {
    const result = normalizeEvent(doc);
    if (!result.ok) continue;
    const event = result.event;
    const status = event.http?.statusCode;
    if (typeof status === 'number' && status >= 500) status5xx += 1;
    if (event.source === 'technical' && (event.severityText === 'ERROR' || (status !== undefined && status >= 500))) {
      technicalErrors += 1;
    }
    if (event.source === 'audit' && event.outcome === 'failure') auditFailures += 1;
  }
  return { technicalErrors, auditFailures, status5xx };
}

export type GatherResult = {
  history: AlertHistoryEntry[];
  evidence: CorrelatedEvidence;
  focusTimestamp?: string;
};

/** Loads alert history + correlated audit/technical counts around a focus time. Read-only. */
export async function gatherEvidence(options: {
  sources: ElasticsearchSources;
  parsed: ParsedTelegramAlert;
  now: Date;
  lookbackHours?: number;
  windowMinutes?: number;
  focusTimestamp?: string;
}): Promise<GatherResult> {
  const lookbackHours = options.lookbackHours ?? 24;
  const windowMinutes = options.windowMinutes ?? DEFAULT_WINDOW_MINUTES;
  const to = options.now.toISOString();
  const from = new Date(options.now.getTime() - lookbackHours * 3_600_000).toISOString();
  const alertDocs = await options.sources.findAlertEvents({ range: { from, to }, limit: 50 });
  const history = alertDocs.map(alertDocumentToHistory).filter((entry): entry is AlertHistoryEntry => Boolean(entry));

  const focus =
    options.focusTimestamp ??
    (options.parsed.ruleName
      ? history.find((entry) => (entry.ruleName ?? '').toLowerCase() === options.parsed.ruleName!.toLowerCase())?.timestamp
      : history[history.length - 1]?.timestamp) ??
    to;

  const [technical, audit] = await Promise.all([
    options.sources.findTechnicalAround({ timestamp: focus, windowMinutes, limit: 50 }),
    options.sources.findAuditAround({ timestamp: focus, windowMinutes, limit: 50 }),
  ]);
  const counts = countNormalizedSignals([...technical, ...audit]);
  const evidence = evidenceFromHistory(history, options.parsed, {
    windowMinutes,
    technicalErrorCount: counts.technicalErrors,
    auditFailureCount: counts.auditFailures,
    status5xxCount: counts.status5xx,
  });
  return { history, evidence, focusTimestamp: focus };
}
