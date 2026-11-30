import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { sanitizeFreeText } from '../privacy/sanitize.js';
import type { TriageResult } from '../triage/types.js';
import type { WatchHandoff } from '../handoff/types.js';

export type PrDraft = {
  title: string;
  branch: string;
  summary: string[];
  testPlan: string[];
  path: string;
};

/** Local PR suggestion only — never opens a GitHub PR. */
export async function writePrDraft(options: {
  casesDir: string;
  handoff: WatchHandoff;
  triage: TriageResult;
  workItemIdentifier?: string;
  now?: Date;
}): Promise<PrDraft> {
  const now = options.now ?? new Date();
  const slug = options.handoff.detectorId.replace(/[^a-z0-9-]+/gi, '-').toLowerCase().slice(0, 40);
  const tap = options.workItemIdentifier?.match(/TAP-(\d+)/i)?.[1];
  const branch = tap ? `fix/tap-${tap}-${slug}` : `fix/sa-${slug}`;
  const title = tap
    ? `fix(obs): ${options.handoff.title} (TAP-${tap})`
    : `fix(obs): investigar ${options.handoff.title}`;
  const summary = [
    `Investigar ${options.handoff.detectorId} (${options.triage.verdict}/${options.triage.confidence}).`,
    sanitizeFreeText(options.handoff.detail, 240),
    ...options.triage.reasons.slice(0, 3).map((r) => sanitizeFreeText(r, 200)),
  ];
  const testPlan = [
    ...options.triage.nextChecks.slice(0, 4).map((c) => sanitizeFreeText(c, 200)),
    'Validar no DEV local (:3002/:5202) sem tocar PRD.',
    'Não mergear sem build-and-unit verde.',
  ];
  await mkdir(options.casesDir, { recursive: true });
  const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, '').replace('T', '-');
  const path = join(options.casesDir, `pr-draft-${stamp}-${options.handoff.handoffId}.md`);
  const body = [
    `# Sugestão de PR (não criada no GitHub)`,
    ``,
    `- Título: ${title}`,
    `- Branch: \`${branch}\``,
    options.workItemIdentifier ? `- Refs: ${options.workItemIdentifier}` : `- Refs: (WI não criado)`,
    ``,
    `## Summary`,
    ...summary.map((line) => `- ${line}`),
    ``,
    `## Test plan`,
    ...testPlan.map((line) => `- [ ] ${line}`),
    ``,
    `> Gerado pelo agente híbrido. Use \`gh pr create\` manualmente após implementar.`,
    ``,
  ].join('\n');
  await writeFile(path, body, 'utf8');
  return { title, branch, summary, testPlan, path };
}
