import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { buildFeedbackSummary } from './feedback-summary.js';
import type { AgentFeedback } from './feedback-types.js';

export const SELECTIVE_LLM_POLICY_VERSION = 1 as const;

export type SelectiveLlmPolicy = {
  schemaVersion: typeof SELECTIVE_LLM_POLICY_VERSION;
  updatedAt: string;
  skipDetectors: string[];
  note: string;
};

export function defaultSelectivePolicy(now = new Date()): SelectiveLlmPolicy {
  return {
    schemaVersion: SELECTIVE_LLM_POLICY_VERSION,
    updatedAt: now.toISOString(),
    skipDetectors: [],
    note: 'Base: skip FP/REDE_CLIENTE/caixa; LLM só REAL/INCONCLUSIVO medium+.',
  };
}

export function policyFromFeedback(items: readonly AgentFeedback[], now = new Date()): SelectiveLlmPolicy {
  const summary = buildFeedbackSummary(items);
  return {
    schemaVersion: SELECTIVE_LLM_POLICY_VERSION,
    updatedAt: now.toISOString(),
    skipDetectors: summary.skipLlmDetectors,
    note: summary.saturationHint,
  };
}

export async function loadSelectivePolicy(runtimeDir: string): Promise<SelectiveLlmPolicy> {
  const path = join(runtimeDir, 'agent', 'selective-llm-policy.json');
  try {
    const raw = JSON.parse(await readFile(path, 'utf8')) as SelectiveLlmPolicy;
    if (raw.schemaVersion !== SELECTIVE_LLM_POLICY_VERSION || !Array.isArray(raw.skipDetectors)) {
      return defaultSelectivePolicy();
    }
    return raw;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return defaultSelectivePolicy();
    return defaultSelectivePolicy();
  }
}

export async function saveSelectivePolicy(runtimeDir: string, policy: SelectiveLlmPolicy): Promise<string> {
  const dir = join(runtimeDir, 'agent');
  await mkdir(dir, { recursive: true });
  const path = join(dir, 'selective-llm-policy.json');
  await writeFile(path, `${JSON.stringify(policy, null, 2)}\n`, 'utf8');
  return path;
}
