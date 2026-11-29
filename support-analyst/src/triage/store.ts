import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { TriageResult } from './types.js';

/** Repository root from src/triage or dist/triage. */
export function repositoryRoot(): string {
  return resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
}

export function defaultTriageDir(): string {
  return join(repositoryRoot(), 'deploy', 'runtime', 'support-analyst', 'triage');
}

export function triageFileStem(result: TriageResult, now: Date): string {
  const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, '').replace('T', '-');
  const key = result.case.parsed.ruleName ?? result.case.parsed.detectorId ?? result.verdict;
  const hash = createHash('sha256').update(key).digest('hex').slice(0, 8);
  return `triage-${result.case.parsed.environment ?? 'na'}-${stamp}-${hash}`;
}

export async function saveTriage(
  dir: string,
  result: TriageResult,
  markdown: string,
  now: Date,
): Promise<{ jsonPath: string; mdPath: string }> {
  await mkdir(dir, { recursive: true });
  const stem = triageFileStem(result, now);
  const jsonPath = join(dir, `${stem}.json`);
  const mdPath = join(dir, `${stem}.md`);
  const serializable = {
    verdict: result.verdict,
    confidence: result.confidence,
    reasons: result.reasons,
    nextChecks: result.nextChecks,
    ruleFamily: result.ruleFamily,
    generatedAt: result.generatedAt,
    parsed: {
      channel: result.case.parsed.channel,
      ruleName: result.case.parsed.ruleName,
      detectorId: result.case.parsed.detectorId,
      state: result.case.parsed.state,
      recovered: result.case.parsed.recovered,
      environment: result.case.parsed.environment,
      empresa: result.case.parsed.empresa,
      horarioBr: result.case.parsed.horarioBr,
      headline: result.case.parsed.headline,
    },
    evidence: result.case.evidence,
    focusTimestamp: result.case.focusTimestamp,
    historyCount: result.case.history.length,
  };
  await writeFile(jsonPath, `${JSON.stringify(serializable, null, 2)}\n`, 'utf8');
  await writeFile(mdPath, `${markdown}\n`, 'utf8');
  return { jsonPath, mdPath };
}
