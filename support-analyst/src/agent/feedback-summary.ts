import type { AgentFeedback } from './feedback-types.js';

export type FeedbackSummary = {
  total: number;
  byRating: Record<string, number>;
  byDetector: Record<string, Record<string, number>>;
  byVerdict: Record<string, Record<string, number>>;
  skipLlmDetectors: string[];
  saturationHint: string;
  text: string;
};

const SKIP_WRONG_THRESHOLD = 3;

/** Builds rates and policy suggestions from append-only agent feedback. */
export function buildFeedbackSummary(items: readonly AgentFeedback[]): FeedbackSummary {
  const byRating: Record<string, number> = { USEFUL: 0, PARTIAL: 0, WRONG: 0 };
  const byDetector: Record<string, Record<string, number>> = {};
  const byVerdict: Record<string, Record<string, number>> = {};

  for (const item of items) {
    byRating[item.rating] = (byRating[item.rating] ?? 0) + 1;
    const detector = item.detectorId ?? '(unknown)';
    const verdict = item.verdict ?? '(unknown)';
    byDetector[detector] ??= { USEFUL: 0, PARTIAL: 0, WRONG: 0 };
    byVerdict[verdict] ??= { USEFUL: 0, PARTIAL: 0, WRONG: 0 };
    byDetector[detector][item.rating] += 1;
    byVerdict[verdict][item.rating] += 1;
  }

  const skipLlmDetectors = Object.entries(byDetector)
    .filter(([, counts]) => (counts.WRONG ?? 0) >= SKIP_WRONG_THRESHOLD && (counts.WRONG ?? 0) > (counts.USEFUL ?? 0))
    .map(([detector]) => detector)
    .sort();

  const total = items.length;
  const usefulRate = total ? ((byRating.USEFUL ?? 0) / total) * 100 : 0;
  const wrongRate = total ? ((byRating.WRONG ?? 0) / total) * 100 : 0;
  let saturationHint =
    total < 30
      ? `Ainda em fase A: ${total}/30 casos revisados. Continue feedback antes de considerar LoRA.`
      : usefulRate >= 60 && wrongRate <= 15
        ? 'Fase A saudável: priorize iterar prompt/policy; LoRA não indicado.'
        : 'Possível saturação de A se USEFUL não subir em 2 iterações de prompt — aí sim avaliar WI de LoRA (fase B).';

  const lines = [
    `# Agent feedback summary (${total} reviews)`,
    ``,
    `- USEFUL: ${byRating.USEFUL ?? 0} (${usefulRate.toFixed(1)}%)`,
    `- PARTIAL: ${byRating.PARTIAL ?? 0}`,
    `- WRONG: ${byRating.WRONG ?? 0} (${wrongRate.toFixed(1)}%)`,
    ``,
    `## Por detector`,
    ...Object.entries(byDetector)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([detector, counts]) => `- ${detector}: U=${counts.USEFUL ?? 0} P=${counts.PARTIAL ?? 0} W=${counts.WRONG ?? 0}`),
    ``,
    `## Por veredito`,
    ...Object.entries(byVerdict)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([verdict, counts]) => `- ${verdict}: U=${counts.USEFUL ?? 0} P=${counts.PARTIAL ?? 0} W=${counts.WRONG ?? 0}`),
    ``,
    `## Sugestões SELECTIVE_LLM`,
    skipLlmDetectors.length
      ? skipLlmDetectors.map((d) => `- Considerar pular LLM em detector: ${d} (WRONG≥${SKIP_WRONG_THRESHOLD} e > USEFUL)`).join('\n')
      : '- Nenhuma sugestão automática de skip por detector.',
    ``,
    `## Gate LoRA (fase B)`,
    saturationHint,
  ];

  return {
    total,
    byRating,
    byDetector,
    byVerdict,
    skipLlmDetectors,
    saturationHint,
    text: lines.join('\n'),
  };
}

export function summarizeAgentFeedback(items: readonly AgentFeedback[]): string {
  return buildFeedbackSummary(items).text;
}
