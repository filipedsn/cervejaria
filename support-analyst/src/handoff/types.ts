import type { DetectorId, ErrorContext, Severity } from '../watch/types.js';

export const HANDOFF_SCHEMA_VERSION = 1 as const;

export type HandoffKind = 'FIRING' | 'RESOLVED' | 'REMINDER';

/** Sanitized watch event for the PC GPU worker. Never includes PII. */
export type WatchHandoff = {
  schemaVersion: typeof HANDOFF_SCHEMA_VERSION;
  handoffId: string;
  kind: HandoffKind;
  detectorId: DetectorId;
  title: string;
  severity: Severity;
  environment: 'dev' | 'prd';
  detail: string;
  firingSince?: string;
  eventAt: string;
  releaseSha?: string;
  context?: ErrorContext;
  nextStep: string;
};
