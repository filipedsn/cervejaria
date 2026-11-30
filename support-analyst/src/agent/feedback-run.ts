import { join } from 'node:path';
import { sanitizeFreeText } from '../privacy/sanitize.js';
import { repositoryRoot } from '../triage/store.js';
import { AgentFeedbackStore, resolveAgentCase } from './feedback-store.js';
import type { AgentFeedbackFlag, AgentFeedbackRating } from './feedback-types.js';
import { summarizeAgentFeedback } from './feedback-summary.js';

export const AGENT_FEEDBACK_USAGE = `agent feedback — avalia um caso do agente (USEFUL|PARTIAL|WRONG)

Usage:
  npm run agent:feedback --prefix support-analyst -- <caseKey|handoffId> USEFUL|PARTIAL|WRONG [--created-at ISO] [--flags A,B] [--comment "..."]
  npm run agent:feedback-summary --prefix support-analyst --

Flags: VERDICT_WRONG, NARRATIVE_WEAK, NARRATIVE_OVERCLAIM, MISSING_CONTEXT, CHECKS_NOT_USEFUL, OTHER
Casos em: deploy/runtime/support-analyst/agent-cases/
Feedback em: deploy/runtime/support-analyst/agent/feedback.jsonl`;

type Env = Record<string, string | undefined>;

export type FeedbackRunDeps = {
  env: Env;
  out?: (text: string) => void;
  err?: (text: string) => void;
  runtimeDir?: string;
  casesDir?: string;
  now?: () => Date;
};

function readFlag(args: string[], name: string): string | undefined {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : undefined;
}

export async function runAgentFeedback(args: string[], deps: FeedbackRunDeps): Promise<number> {
  const out = deps.out ?? ((text: string) => process.stdout.write(text));
  const err = deps.err ?? ((text: string) => process.stderr.write(text));
  if (args.includes('--help') || args.length === 0) {
    out(`${AGENT_FEEDBACK_USAGE}\n`);
    return args.includes('--help') ? 0 : 2;
  }

  const rootRuntime = deps.runtimeDir ?? join(repositoryRoot(), 'deploy', 'runtime', 'support-analyst');
  const casesDir = deps.casesDir ?? join(rootRuntime, 'agent-cases');
  const store = new AgentFeedbackStore(rootRuntime);

  if (args[0] === '--summary' || args.includes('--summary')) {
    const list = await store.list();
    out(`${summarizeAgentFeedback(list)}\n`);
    const { policyFromFeedback, saveSelectivePolicy } = await import('./selective-policy.js');
    const path = await saveSelectivePolicy(rootRuntime, policyFromFeedback(list, deps.now?.() ?? new Date()));
    out(`policy: ${path}\n`);
    return 0;
  }

  const caseKey = args[0];
  const rating = args[1] as AgentFeedbackRating | undefined;
  if (!caseKey || !rating) {
    err(`agent feedback: informe caseKey e rating\n\n${AGENT_FEEDBACK_USAGE}\n`);
    return 2;
  }

  const createdAt = readFlag(args, '--created-at') ?? (deps.now?.() ?? new Date()).toISOString();
  const flagsRaw = readFlag(args, '--flags');
  const flags = flagsRaw ? (flagsRaw.split(',').map((f) => f.trim()).filter(Boolean) as AgentFeedbackFlag[]) : undefined;
  const comment = readFlag(args, '--comment');

  try {
    const resolved = await resolveAgentCase(casesDir, caseKey);
    const feedback = await store.append(
      {
        caseKey: resolved?.handoffId ?? caseKey,
        createdAt,
        rating,
        flags,
        comment,
        handoffId: resolved?.handoffId,
        detectorId: resolved?.detectorId,
        verdict: resolved?.verdict,
        narrativeSample: rating === 'USEFUL' ? resolved?.narrative : undefined,
      },
      async (key) => Boolean(await resolveAgentCase(casesDir, key)) || Boolean(resolved),
    );
    out(`${JSON.stringify({ feedbackId: feedback.feedbackId, caseKey: feedback.caseKey, rating: feedback.rating }, null, 2)}\n`);
    return 0;
  } catch (error) {
    err(`agent feedback: ${sanitizeFreeText(error instanceof Error ? error.message : String(error), 300)}\n`);
    return 2;
  }
}
