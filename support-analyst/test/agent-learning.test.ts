import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { buildWatchHandoff } from '../src/handoff/build.js';
import { buildAgentNarrativePrompt } from '../src/agent/llm-narrative.js';
import { buildFewShotFromFeedback, AGENT_NARRATIVE_PROMPT_VERSION } from '../src/agent/few-shot.js';
import { AgentFeedbackStore, createAgentFeedback } from '../src/agent/feedback-store.js';
import { buildFeedbackSummary } from '../src/agent/feedback-summary.js';
import { runAgentFeedback } from '../src/agent/feedback-run.js';
import { handoffToTriageCase } from '../src/agent/map-handoff.js';
import { evaluateTriage } from '../src/triage/heuristics.js';
import { emptyEvidence, evidenceFromHistory } from '../src/triage/evidence.js';
import { shouldUseLlm } from '../src/agent/selective-llm.js';
import { policyFromFeedback } from '../src/agent/selective-policy.js';
import type { AgentFeedback } from '../src/agent/feedback-types.js';

test('prompt v2 includes version and few-shot blocks', () => {
  const handoff = buildWatchHandoff({
    kind: 'FIRING',
    detectorId: 'error-log-surge',
    environment: 'prd',
    detail: 'surto',
    eventAt: '2026-11-29T20:00:00.000Z',
  });
  const triage = evaluateTriage(handoffToTriageCase(handoff));
  const prompt = buildAgentNarrativePrompt({
    handoff,
    triage,
    fewShot: {
      usefulExamples: ['Há surto de ERROR sem 5xx confirmado; investigar correlationId.'],
      antiExamples: ['Evitar: afirmar outage total sem evidência'],
    },
  });
  assert.match(prompt, new RegExp(AGENT_NARRATIVE_PROMPT_VERSION));
  assert.match(prompt, /Exemplos de narrativa útil/);
  assert.match(prompt, /Anti-exemplos/);
  assert.match(prompt, /Não contradiga o veredito/);
});

test('buildFewShotFromFeedback picks USEFUL samples and WRONG anti-examples', () => {
  const items: AgentFeedback[] = [
    createAgentFeedback({
      caseKey: 'a',
      createdAt: '2026-11-29T20:00:00.000Z',
      rating: 'USEFUL',
      narrativeSample: 'Narrativa boa sem overclaim.',
    }),
    createAgentFeedback({
      caseKey: 'b',
      createdAt: '2026-11-29T20:01:00.000Z',
      rating: 'WRONG',
      flags: ['NARRATIVE_OVERCLAIM'],
      comment: 'Inventou causa raiz',
    }),
  ];
  const bundle = buildFewShotFromFeedback(items);
  assert.equal(bundle.usefulExamples.length, 1);
  assert.equal(bundle.antiExamples.length, 1);
  assert.match(bundle.antiExamples[0]!, /Inventou causa raiz|NARRATIVE_OVERCLAIM/);
});

test('error-log-surge without Elastic counts stays INCONCLUSIVO (no invented 5xx)', () => {
  const handoff = buildWatchHandoff({
    kind: 'FIRING',
    detectorId: 'error-log-surge',
    environment: 'prd',
    detail: '30 logs ERROR',
    eventAt: '2026-11-29T20:00:00.000Z',
  });
  const triage = evaluateTriage(handoffToTriageCase(handoff));
  assert.equal(triage.verdict, 'INCONCLUSIVO');
});

test('error-log-surge with real correlated evidence is REAL', () => {
  const handoff = buildWatchHandoff({
    kind: 'FIRING',
    detectorId: 'error-log-surge',
    environment: 'prd',
    detail: '30 logs ERROR',
    eventAt: '2026-11-29T20:00:00.000Z',
  });
  const triageCase = handoffToTriageCase(handoff);
  triageCase.evidence = evidenceFromHistory(triageCase.history, triageCase.parsed, {
    ...emptyEvidence(),
    technicalErrorCount: 8,
    status5xxCount: 3,
  });
  assert.equal(evaluateTriage(triageCase).verdict, 'REAL');
});

test('shouldUseLlm respects selective policy skipDetectors', () => {
  assert.equal(
    shouldUseLlm({
      verdict: 'REAL',
      confidence: 'high',
      detectorId: 'error-log-surge',
      policy: { skipDetectors: ['error-log-surge'] },
    }),
    false,
  );
});

test('feedback summary suggests skip when WRONG dominates a detector', () => {
  const items: AgentFeedback[] = [1, 2, 3].map((n) =>
    createAgentFeedback({
      caseKey: `c${n}`,
      createdAt: `2026-11-29T20:0${n}:00.000Z`,
      rating: 'WRONG',
      detectorId: 'error-log-surge',
      verdict: 'REAL',
      flags: ['VERDICT_WRONG'],
    }),
  );
  const summary = buildFeedbackSummary(items);
  assert.ok(summary.skipLlmDetectors.includes('error-log-surge'));
  const policy = policyFromFeedback(items);
  assert.ok(policy.skipDetectors.includes('error-log-surge'));
});

test('agent feedback CLI appends USEFUL for an existing case file', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'afb-'));
  const casesDir = join(dir, 'agent-cases');
  await mkdir(casesDir, { recursive: true });
  const handoffId = 'fixturefeedback01';
  await writeFile(
    join(casesDir, `case-20261129-200000-${handoffId}.json`),
    JSON.stringify({
      handoffId,
      verdict: 'REDE_CLIENTE',
      narrative: 'Site público fora sem 5xx correlato; provável rede do cliente.',
      handoff: { handoffId, detectorId: 'public-site-down' },
    }),
    'utf8',
  );
  const chunks: string[] = [];
  const code = await runAgentFeedback([handoffId, 'USEFUL', '--created-at', '2026-11-29T20:05:00.000Z'], {
    env: {},
    runtimeDir: dir,
    casesDir,
    out: (t) => chunks.push(t),
    err: () => undefined,
  });
  assert.equal(code, 0);
  const store = new AgentFeedbackStore(dir);
  const list = await store.list();
  assert.equal(list.length, 1);
  assert.equal(list[0]?.rating, 'USEFUL');
  assert.match(list[0]?.narrativeSample ?? '', /rede do cliente/i);
  assert.match(chunks.join(''), /USEFUL/);
  await rm(dir, { recursive: true, force: true });
});

test('agent feedback-summary writes selective policy file', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'afb-sum-'));
  const store = new AgentFeedbackStore(dir);
  const casesDir = join(dir, 'agent-cases');
  await mkdir(casesDir, { recursive: true });
  await writeFile(join(casesDir, 'case-x-hid.json'), JSON.stringify({ handoffId: 'hid', handoff: { handoffId: 'hid', detectorId: 'public-site-down' }, verdict: 'REDE_CLIENTE' }), 'utf8');
  await store.append(
    { caseKey: 'hid', createdAt: '2026-11-29T20:00:00.000Z', rating: 'USEFUL', detectorId: 'public-site-down', verdict: 'REDE_CLIENTE' },
    async () => true,
  );
  const out: string[] = [];
  const code = await runAgentFeedback(['--summary'], {
    env: {},
    runtimeDir: dir,
    casesDir,
    out: (t) => out.push(t),
    err: () => undefined,
  });
  assert.equal(code, 0);
  assert.match(out.join(''), /Agent feedback summary/);
  const policy = JSON.parse(await readFile(join(dir, 'agent', 'selective-llm-policy.json'), 'utf8')) as { schemaVersion: number };
  assert.equal(policy.schemaVersion, 1);
  await rm(dir, { recursive: true, force: true });
});
