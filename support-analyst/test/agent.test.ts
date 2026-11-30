import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { buildWatchHandoff } from '../src/handoff/build.js';
import { handoffToTriageCase } from '../src/agent/map-handoff.js';
import { evaluateTriage } from '../src/triage/heuristics.js';
import { shouldUseLlm } from '../src/agent/selective-llm.js';
import { processHandoff } from '../src/agent/process.js';
import { AgentActionState } from '../src/agent/rate-limit.js';
import { readAgentActionsConfig } from '../src/agent/actions-config.js';
import { runAgent } from '../src/agent/run.js';

test('shouldUseLlm skips FP and network, keeps REAL medium+', () => {
  assert.equal(shouldUseLlm({ verdict: 'FALSO_POSITIVO', confidence: 'high' }), false);
  assert.equal(shouldUseLlm({ verdict: 'REDE_CLIENTE', confidence: 'medium' }), false);
  assert.equal(shouldUseLlm({ verdict: 'REAL', confidence: 'high' }), true);
  assert.equal(shouldUseLlm({ verdict: 'INCONCLUSIVO', confidence: 'low' }), false);
  assert.equal(shouldUseLlm({ verdict: 'INCONCLUSIVO', confidence: 'medium' }), true);
});

test('public-site-down handoff maps to REDE_CLIENTE without LLM need', () => {
  const handoff = buildWatchHandoff({
    kind: 'FIRING',
    detectorId: 'public-site-down',
    environment: 'prd',
    detail: 'timeout em /api/ready',
    eventAt: '2026-11-29T19:00:00.000Z',
  });
  const triage = evaluateTriage(handoffToTriageCase(handoff));
  assert.equal(triage.verdict, 'REDE_CLIENTE');
  assert.equal(shouldUseLlm({ verdict: triage.verdict, confidence: triage.confidence, detectorId: handoff.detectorId }), false);
});

test('processHandoff writes case and suggested item for INCONCLUSIVO without Plane', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'agent-'));
  const handoff = buildWatchHandoff({
    kind: 'FIRING',
    detectorId: 'error-log-surge',
    environment: 'prd',
    detail: '30 logs ERROR',
    eventAt: '2026-11-29T19:00:00.000Z',
  });
  const actions = readAgentActionsConfig({
    SUPPORT_ANALYST_AGENT_PLANE_CREATE: 'false',
    SUPPORT_ANALYST_AGENT_TELEGRAM: 'false',
  });
  assert.equal(actions.ok, true);
  if (!actions.ok) return;
  const result = await processHandoff({
    handoff,
    casesDir: join(dir, 'cases'),
    llm: { enabled: false, endpoint: 'http://127.0.0.1:11434', model: 'gemma4:12b', timeoutMs: 1000, numCtx: 1024, keepAlive: '5m' },
    actions: actions.config,
    actionState: new AgentActionState(dir),
    now: new Date('2026-11-29T19:01:00.000Z'),
  });
  assert.equal(result.triage.verdict, 'INCONCLUSIVO');
  assert.equal(result.plane.status, 'skipped');
  assert.ok(result.suggestedLocalPath);
  const md = await readFile(result.caseMdPath, 'utf8');
  assert.match(md, /Veredito: \*\*INCONCLUSIVO\*\*/);
  await rm(dir, { recursive: true, force: true });
});

test('runAgent fixture processes handoff offline', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'agent-run-'));
  const fixture = join(dir, 'h.json');
  await writeFile(
    fixture,
    JSON.stringify(buildWatchHandoff({
      kind: 'FIRING',
      detectorId: 'public-site-down',
      environment: 'prd',
      detail: 'down',
      eventAt: '2026-11-29T19:00:00.000Z',
    })),
    'utf8',
  );
  const chunks: string[] = [];
  const code = await runAgent(['--fixture', fixture], {
    env: {
      SUPPORT_ANALYST_ENV: 'prd',
      SUPPORT_ANALYST_LLM_ENABLED: 'false',
      SUPPORT_ANALYST_AGENT_PLANE_CREATE: 'false',
      SUPPORT_ANALYST_AGENT_TELEGRAM: 'false',
    },
    casesDir: join(dir, 'cases'),
    runtimeDir: dir,
    out: (t) => chunks.push(t),
    err: () => undefined,
  });
  assert.equal(code, 0);
  assert.match(chunks.join(''), /REDE_CLIENTE/);
  const cases = await readdir(join(dir, 'cases'));
  assert.ok(cases.some((name) => name.endsWith('.md')));
  await rm(dir, { recursive: true, force: true });
});
