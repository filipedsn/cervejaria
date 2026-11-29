import { createHash, randomUUID } from 'node:crypto';
import { scrubPersonalData, toSafeErrorContext } from '../notify/privacy.js';
import { DETECTOR_RULES, type DetectorId, type ErrorContext } from '../watch/types.js';
import { HANDOFF_SCHEMA_VERSION, type HandoffKind, type WatchHandoff } from './types.js';

export type BuildHandoffInput = {
  kind: HandoffKind;
  detectorId: DetectorId;
  environment: 'dev' | 'prd';
  detail: string;
  eventAt: string;
  firingSince?: string;
  releaseSha?: string;
  context?: ErrorContext;
};

/** Builds a scrubbed handoff document. Fail-soft: never throws on scrub. */
export function buildWatchHandoff(input: BuildHandoffInput): WatchHandoff {
  const rule = DETECTOR_RULES[input.detectorId];
  const context = input.context ? toSafeErrorContext(input.context) : undefined;
  const handoffId = createHash('sha256')
    .update(`${input.kind}|${input.detectorId}|${input.eventAt}|${randomUUID()}`)
    .digest('hex')
    .slice(0, 16);
  return {
    schemaVersion: HANDOFF_SCHEMA_VERSION,
    handoffId,
    kind: input.kind,
    detectorId: input.detectorId,
    title: rule.title,
    severity: rule.severity,
    environment: input.environment,
    detail: scrubPersonalData(input.detail).slice(0, 500),
    firingSince: input.firingSince,
    eventAt: input.eventAt,
    releaseSha: input.releaseSha?.replace(/[^a-f0-9]/gi, '').slice(0, 40) || undefined,
    context: context && (context.routes.length || context.correlationIds.length) ? context : undefined,
    nextStep: rule.nextStep,
  };
}
