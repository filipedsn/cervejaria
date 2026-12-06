import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { parseTriageArgs } from '../src/triage/args.js';
import { evidenceFromHistory, emptyEvidence } from '../src/triage/evidence.js';
import { classifyRuleFamily, evaluateTriage } from '../src/triage/heuristics.js';
import { parseTelegramAlert, stripTelegramMarkup } from '../src/triage/parse-telegram.js';
import { runTriage } from '../src/triage/run.js';
import type { AlertHistoryEntry, ParsedTelegramAlert } from '../src/triage/types.js';

function parsed(overrides: Partial<ParsedTelegramAlert> = {}): ParsedTelegramAlert {
  return {
    channel: 'KIBANA',
    ruleName: 'quiver-tap-5xx-rate-prd',
    recovered: false,
    environment: 'prd',
    rawText: 'synthetic',
    ...overrides,
  };
}

test('stripTelegramMarkup removes HTML and keeps rule text', () => {
  const plain = stripTelegramMarkup('[KIBANA] <b>ERRO</b>\nRegra: <code>quiver-tap-ui-error-prd</code>');
  assert.match(plain, /Regra:\s*quiver-tap-ui-error-prd/);
  assert.equal(plain.includes('<code>'), false);
});

test('parseTelegramAlert extracts kibana operational fields', () => {
  const text = `[KIBANA] 🚨 ERRO NA OPERACAO

<b>Empresa:</b> Acme
Estado: active | Ambiente: PRD
Horario: 29/11/2026, 14:00 (Brasilia)
Regra: <code>quiver-tap-ui-error-prd</code>`;
  const result = parseTelegramAlert(text);
  assert.equal(result.channel, 'KIBANA');
  assert.equal(result.ruleName, 'quiver-tap-ui-error-prd');
  assert.equal(result.empresa, 'Acme');
  assert.equal(result.environment, 'prd');
  assert.equal(result.recovered, false);
});

test('parseTelegramAlert detects recover and analyst detector', () => {
  const recovered = parseTelegramAlert('[KIBANA] ✅ RECUPERADO — API\nEstado: recovered | Ambiente: Produção\nRegra: quiver-tap-api-ready-down-prd');
  assert.equal(recovered.recovered, true);
  assert.equal(recovered.environment, 'prd');
  const analyst = parseTelegramAlert('[ANALISTA] 🚨 SEV1 — Site público fora\nDetector: public-site-down\nDesde: 29/11/2026, 10:00 (Brasília)');
  assert.equal(analyst.channel, 'ANALISTA');
  assert.equal(analyst.detectorId, 'public-site-down');
  // TAP-209: o prefixo novo é [VIGIA]; as mensagens antigas [ANALISTA] continuam lidas igual.
  const watch = parseTelegramAlert('[VIGIA] ⚠️ SEV2 — Caminho de alertas parado (poller do Telegram)\nDetector: alert-path-unhealthy\nDesde: 06/12/2026, 10:00 (Brasília)');
  assert.equal(watch.channel, 'ANALISTA');
  assert.equal(watch.detectorId, 'alert-path-unhealthy');
});

test('classifyRuleFamily covers public, infra and business', () => {
  assert.equal(classifyRuleFamily(parsed({ ruleName: 'quiver-tap-public-ready-down-prd' })), 'availability_public');
  assert.equal(classifyRuleFamily(parsed({ ruleName: 'quiver-tap-postgres-tcp-down-prd' })), 'infra_strong');
  assert.equal(classifyRuleFamily(parsed({ channel: 'NEGOCIO', ruleName: 'quiver-tap-ui-negocio-prd' })), 'business');
  assert.equal(classifyRuleFamily(parsed({ channel: 'MONITOR_EXTERNO', ruleName: undefined })), 'external_monitor');
});

test('evaluateTriage marks public down without app failure as REDE_CLIENTE', () => {
  const history: AlertHistoryEntry[] = [
    { timestamp: '2026-11-29T17:00:00.000Z', ruleName: 'quiver-tap-public-ready-down-prd', alertState: 'active' },
  ];
  const result = evaluateTriage({
    parsed: parsed({ ruleName: 'quiver-tap-public-ready-down-prd' }),
    history,
    evidence: evidenceFromHistory(history, parsed({ ruleName: 'quiver-tap-public-ready-down-prd' })),
  });
  assert.equal(result.verdict, 'REDE_CLIENTE');
});

test('evaluateTriage marks fast recover without correlated failure as FALSO_POSITIVO', () => {
  const history: AlertHistoryEntry[] = [
    { timestamp: '2026-11-29T17:00:00.000Z', ruleName: 'quiver-tap-ui-error-prd', alertState: 'active' },
    { timestamp: '2026-11-29T17:04:00.000Z', ruleName: 'quiver-tap-ui-error-prd', alertState: 'recovered' },
  ];
  const input = parsed({ ruleName: 'quiver-tap-ui-error-prd', recovered: true });
  const result = evaluateTriage({
    parsed: input,
    history,
    evidence: evidenceFromHistory(history, input),
  });
  assert.equal(result.verdict, 'FALSO_POSITIVO');
});

test('evaluateTriage marks 5xx with technical errors as REAL', () => {
  const history: AlertHistoryEntry[] = [
    { timestamp: '2026-11-29T17:00:00.000Z', ruleName: 'quiver-tap-5xx-rate-prd', alertState: 'active' },
  ];
  const input = parsed({ ruleName: 'quiver-tap-5xx-rate-prd' });
  const result = evaluateTriage({
    parsed: input,
    history,
    evidence: evidenceFromHistory(history, input, { ...emptyEvidence(), technicalErrorCount: 5, status5xxCount: 4 }),
  });
  assert.equal(result.verdict, 'REAL');
  assert.equal(result.confidence, 'high');
});

test('evaluateTriage stays INCONCLUSIVO when evidence conflicts', () => {
  const history: AlertHistoryEntry[] = [
    { timestamp: '2026-11-29T17:00:00.000Z', ruleName: 'quiver-tap-telemetry-gap-prd', alertState: 'active' },
    { timestamp: '2026-11-29T17:01:00.000Z', ruleName: 'quiver-tap-telemetry-gap-prd', alertState: 'active' },
    { timestamp: '2026-11-29T17:02:00.000Z', ruleName: 'quiver-tap-telemetry-gap-prd', alertState: 'active' },
  ];
  const input = parsed({ ruleName: 'quiver-tap-telemetry-gap-prd', recovered: false });
  const result = evaluateTriage({
    parsed: input,
    history,
    evidence: evidenceFromHistory(history, input),
  });
  assert.equal(result.verdict, 'INCONCLUSIVO');
});

test('parseTriageArgs validates modes', () => {
  assert.equal(parseTriageArgs(['--help']).ok && parseTriageArgs(['--help']).mode, 'help');
  const last = parseTriageArgs(['--last', '10', '--env', 'dev']);
  assert.equal(last.ok && last.mode === 'last' && last.limit, 10);
  const bad = parseTriageArgs(['--last', '0']);
  assert.equal(bad.ok, false);
});

test('runTriage fixture mode writes markdown and json without Elastic', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'triage-'));
  const fixturePath = join(dir, 'case.json');
  await writeFile(
    fixturePath,
    JSON.stringify({
      telegram: '[MONITOR EXTERNO] SEV1 site down\nAmbiente: PRD\nEstado: active',
      history: [{ timestamp: '2026-11-29T17:00:00.000Z', ruleName: 'uptime-external', alertState: 'active' }],
      evidence: { technicalErrorCount: 0, status5xxCount: 0 },
      generatedAt: '2026-11-29T17:05:00.000Z',
    }),
    'utf8',
  );
  const chunks: string[] = [];
  const code = await runTriage(['--fixture', fixturePath], {
    env: {},
    triageDir: dir,
    out: (text) => {
      chunks.push(text);
    },
    err: () => undefined,
  });
  assert.equal(code, 0);
  assert.match(chunks.join(''), /REDE_CLIENTE/);
  const mdName = (await readdir(dir)).find((name) => name.endsWith('.md'));
  assert.ok(mdName);
  const md = await readFile(join(dir, mdName), 'utf8');
  assert.match(md, /Veredito: \*\*REDE_CLIENTE\*\*/);
  await rm(dir, { recursive: true, force: true });
});
