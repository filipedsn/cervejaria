import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { sanitizeFreeText } from '../privacy/sanitize.js';
import type { TriageResult } from '../triage/types.js';
import type { WatchHandoff } from '../handoff/types.js';
import type { PlaneCreateResult } from './plane-create.js';

export type AgentCaseRecord = {
  handoffId: string;
  generatedAt: string;
  verdict: string;
  confidence: string;
  llmUsed: boolean;
  llmStatus: string;
  narrative?: string;
  plane?: PlaneCreateResult;
  prDraftPath?: string;
  suggestedLocalPath?: string;
};

export async function writeAgentCase(options: {
  casesDir: string;
  handoff: WatchHandoff;
  triage: TriageResult;
  llmUsed: boolean;
  llmStatus: string;
  narrative?: string;
  plane?: PlaneCreateResult;
  prDraftPath?: string;
  suggestedLocalPath?: string;
  now?: Date;
}): Promise<{ jsonPath: string; mdPath: string }> {
  const now = options.now ?? new Date();
  await mkdir(options.casesDir, { recursive: true });
  const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, '').replace('T', '-');
  const stem = `case-${stamp}-${options.handoff.handoffId}`;
  const jsonPath = join(options.casesDir, `${stem}.json`);
  const mdPath = join(options.casesDir, `${stem}.md`);
  const record: AgentCaseRecord = {
    handoffId: options.handoff.handoffId,
    generatedAt: now.toISOString(),
    verdict: options.triage.verdict,
    confidence: options.triage.confidence,
    llmUsed: options.llmUsed,
    llmStatus: options.llmStatus,
    narrative: options.narrative,
    plane: options.plane,
    prDraftPath: options.prDraftPath,
    suggestedLocalPath: options.suggestedLocalPath,
  };
  await writeFile(jsonPath, `${JSON.stringify({ ...record, handoff: options.handoff, triage: {
    verdict: options.triage.verdict,
    confidence: options.triage.confidence,
    reasons: options.triage.reasons,
    nextChecks: options.triage.nextChecks,
    ruleFamily: options.triage.ruleFamily,
  } }, null, 2)}\n`, 'utf8');

  const md = [
    `# Caso do agente — ${options.handoff.detectorId}`,
    ``,
    `- Veredito: **${options.triage.verdict}** (${options.triage.confidence})`,
    `- Detector: ${options.handoff.detectorId} / ${options.handoff.severity}`,
    `- Ambiente: ${options.handoff.environment}`,
    `- LLM: ${options.llmUsed ? options.llmStatus : 'não usado'}`,
    options.plane ? `- Plane: ${options.plane.status}${options.plane.status === 'created' ? ` ${options.plane.identifier}` : ` (${'reason' in options.plane ? options.plane.reason : ''})`}` : '',
    options.prDraftPath ? `- PR draft: ${options.prDraftPath}` : '',
    ``,
    `## Detalhe`,
    sanitizeFreeText(options.handoff.detail, 500),
    ``,
    `## Razões`,
    ...options.triage.reasons.map((r) => `- ${sanitizeFreeText(r, 300)}`),
    ``,
    `## Próximos checks`,
    ...options.triage.nextChecks.map((c) => `- ${sanitizeFreeText(c, 300)}`),
    options.narrative ? `\n## Narrativa LLM\n${sanitizeFreeText(options.narrative, 1200)}\n` : '',
    `\n> Shadow: sem remediação em produção.\n`,
  ].filter(Boolean).join('\n');
  await writeFile(mdPath, md, 'utf8');
  return { jsonPath, mdPath };
}

export async function writeSuggestedItem(options: {
  casesDir: string;
  handoff: WatchHandoff;
  triage: TriageResult;
  now?: Date;
}): Promise<string> {
  const now = options.now ?? new Date();
  await mkdir(options.casesDir, { recursive: true });
  const path = join(options.casesDir, `suggested-${options.handoff.handoffId}.md`);
  const body = [
    `Suggested Plane Item`,
    `Título: [SA] Investigar ${options.handoff.title}`,
    `Problema: ${sanitizeFreeText(options.handoff.detail, 300)}`,
    `Impacto: veredito ${options.triage.verdict} (${options.triage.confidence})`,
    `Evidência: handoff ${options.handoff.handoffId}; detector ${options.handoff.detectorId}`,
    `Prioridade sugerida: ${options.handoff.severity === 'SEV1' ? 'urgent' : 'high'}`,
    `Labels sugeridas: Support Analyst, Observability`,
    ``,
  ].join('\n');
  await writeFile(path, body, 'utf8');
  return path;
}
