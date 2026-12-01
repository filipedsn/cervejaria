import type { LocalLlmConfig } from '../config.js';
import type { WatchHandoff } from '../handoff/types.js';
import { evaluateTriage } from '../triage/heuristics.js';
import type { TriageResult } from '../triage/types.js';
import type { AgentActionsConfig } from './actions-config.js';
import { writeAgentCase, writeSuggestedItem } from './case-store.js';
import { buildFewShotFromFeedback } from './few-shot.js';
import type { AgentFeedback } from './feedback-types.js';
import { generateAgentNarrative } from './llm-narrative.js';
import { handoffToTriageCase } from './map-handoff.js';
import { maybeCreatePlaneWorkItem, type PlaneCreateResult } from './plane-create.js';
import { writePrDraft } from './pr-draft.js';
import type { AgentActionState } from './rate-limit.js';
import { shouldUseLlm } from './selective-llm.js';
import type { SelectiveLlmPolicy } from './selective-policy.js';

export type ProcessHandoffResult = {
  triage: TriageResult;
  llmUsed: boolean;
  llmStatus: string;
  narrative?: string;
  plane: PlaneCreateResult;
  caseMdPath: string;
  caseJsonPath: string;
  prDraftPath?: string;
  suggestedLocalPath?: string;
  agentTelegramText?: string;
};

export async function processHandoff(options: {
  handoff: WatchHandoff;
  casesDir: string;
  llm: LocalLlmConfig;
  actions: AgentActionsConfig;
  actionState: AgentActionState;
  now?: Date;
  fetchImpl?: typeof fetch;
  feedbackHistory?: readonly AgentFeedback[];
  selectivePolicy?: SelectiveLlmPolicy;
}): Promise<ProcessHandoffResult> {
  const now = options.now ?? new Date();
  const triage = evaluateTriage(handoffToTriageCase(options.handoff), now.toISOString());
  const useLlm = shouldUseLlm({
    verdict: triage.verdict,
    confidence: triage.confidence,
    detectorId: options.handoff.detectorId,
    policy: options.selectivePolicy,
  });

  let llmUsed = false;
  let llmStatus = 'skipped';
  let narrative: string | undefined;
  let llmValidated = false;
  if (useLlm) {
    llmUsed = true;
    const fewShot = buildFewShotFromFeedback(options.feedbackHistory ?? []);
    const result = await generateAgentNarrative({
      config: options.llm,
      handoff: options.handoff,
      triage,
      fewShot,
      fetchImpl: options.fetchImpl,
    });
    if (result.status === 'ok') {
      llmStatus = `ok:${result.promptVersion}`;
      narrative = result.text;
      llmValidated = true;
    } else {
      llmStatus = `${result.status}:${result.reason}`;
    }
  }

  let suggestedLocalPath: string | undefined;
  if (triage.verdict === 'INCONCLUSIVO') {
    suggestedLocalPath = await writeSuggestedItem({
      casesDir: options.casesDir,
      handoff: options.handoff,
      triage,
      now,
    });
  }

  const plane = await maybeCreatePlaneWorkItem({
    config: options.actions,
    state: options.actionState,
    handoff: options.handoff,
    triage,
    llmValidated,
    now,
    fetchImpl: options.fetchImpl,
  });

  let prDraftPath: string | undefined;
  if (triage.verdict === 'REAL' && (triage.confidence === 'high' || triage.confidence === 'medium')) {
    const draft = await writePrDraft({
      casesDir: options.casesDir,
      handoff: options.handoff,
      triage,
      workItemIdentifier: plane.status === 'created' ? plane.identifier : undefined,
      now,
    });
    prDraftPath = draft.path;
  }

  const saved = await writeAgentCase({
    casesDir: options.casesDir,
    handoff: options.handoff,
    triage,
    llmUsed,
    llmStatus,
    narrative,
    plane,
    prDraftPath,
    suggestedLocalPath,
    now,
  });

  const agentTelegramText = options.actions.telegramAgentEnabled
    ? [
        `[AGENTE] ${triage.verdict} (${triage.confidence}) — ${options.handoff.title}`,
        `Detector: ${options.handoff.detectorId}`,
        plane.status === 'created' ? `Plane: ${plane.identifier}` : `Plane: ${plane.status}`,
        `Caso: ${saved.mdPath}`,
      ].join('\n')
    : undefined;

  return {
    triage,
    llmUsed,
    llmStatus,
    narrative,
    plane,
    caseMdPath: saved.mdPath,
    caseJsonPath: saved.jsonPath,
    prDraftPath,
    suggestedLocalPath,
    agentTelegramText,
  };
}
