import { sanitizeFreeText } from '../privacy/sanitize.js';
import type { AgentFeedback } from './feedback-types.js';

export const AGENT_NARRATIVE_PROMPT_VERSION = 'agent-narrative-v2';

export type FewShotBundle = {
  usefulExamples: string[];
  antiExamples: string[];
};

/** Builds sanitized few-shot / anti-examples from feedback history (max 3 each). */
export function buildFewShotFromFeedback(items: readonly AgentFeedback[], limit = 3): FewShotBundle {
  const usefulExamples: string[] = [];
  const antiExamples: string[] = [];
  for (const item of [...items].reverse()) {
    if (usefulExamples.length >= limit && antiExamples.length >= limit) break;
    if (item.rating === 'USEFUL' && item.narrativeSample && usefulExamples.length < limit) {
      usefulExamples.push(sanitizeFreeText(item.narrativeSample, 400));
    }
    if (
      (item.rating === 'WRONG' || item.flags?.includes('NARRATIVE_OVERCLAIM') || item.flags?.includes('NARRATIVE_WEAK')) &&
      antiExamples.length < limit
    ) {
      const hint = item.comment || item.flags?.join(', ') || item.rating;
      antiExamples.push(sanitizeFreeText(`Evitar: ${hint}`, 200));
    }
  }
  return { usefulExamples, antiExamples };
}

export function renderFewShotBlock(bundle: FewShotBundle): string {
  const lines: string[] = [];
  if (bundle.usefulExamples.length) {
    lines.push('Exemplos de narrativa útil (imite o estilo, não copie fatos inventados):');
    bundle.usefulExamples.forEach((example, index) => {
      lines.push(`${index + 1}. ${example}`);
    });
  }
  if (bundle.antiExamples.length) {
    lines.push('Anti-exemplos (não faça isto):');
    bundle.antiExamples.forEach((example, index) => {
      lines.push(`${index + 1}. ${example}`);
    });
  }
  return lines.join('\n');
}
