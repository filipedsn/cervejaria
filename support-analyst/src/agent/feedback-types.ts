export const AGENT_FEEDBACK_SCHEMA_VERSION = 1 as const;

export type AgentFeedbackRating = 'USEFUL' | 'PARTIAL' | 'WRONG';

export type AgentFeedbackFlag =
  | 'VERDICT_WRONG'
  | 'NARRATIVE_WEAK'
  | 'NARRATIVE_OVERCLAIM'
  | 'MISSING_CONTEXT'
  | 'CHECKS_NOT_USEFUL'
  | 'OTHER';

export type AgentFeedback = {
  schemaVersion: typeof AGENT_FEEDBACK_SCHEMA_VERSION;
  feedbackId: string;
  caseKey: string;
  handoffId?: string;
  detectorId?: string;
  verdict?: string;
  createdAt: string;
  rating: AgentFeedbackRating;
  flags?: AgentFeedbackFlag[];
  comment?: string;
  /** Optional sanitized narrative snippet for few-shot (from USEFUL cases). */
  narrativeSample?: string;
};
