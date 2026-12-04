#!/usr/bin/env node
/**
 * Gate 0 DEV — bateria repetível contra Elasticsearch local (Kibana :5601).
 * Uso:
 *   node scripts/observability/gate0-dev.mjs
 *   node scripts/observability/gate0-dev.mjs --window 4h --json
 *   npm run obs:gate0
 *
 * Só alvo DEV (localhost). Não toca PRD.
 */
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { assertSafeEndpoint, createRequest, readEnvFile } from './apply-retention.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

export const DEFAULTS = {
  serviceName: 'quiver-tap-api-dev',
  traces: 'traces-*.otel-dev*',
  audit: 'logs-audit*.otel-dev*',
  technical: 'logs-technical*.otel-dev*',
  window: '2h',
  kibana: 'http://localhost:5601',
};

/** P0 actions from INSTRUMENTATION_MAP / TAP-207. */
export const P0_ACTIONS = [
  'auth.login.succeeded',
  'auth.login.failed',
  'transacao.cash_register_opened',
  'transacao.cash_register_closed',
  'transacao.kitchen_order_created',
  'transacao.kitchen_order_status_changed',
  'transacao.sale_payment_recorded',
  'transacao.portal_pedido_criado',
  'transacao.comanda_criada',
  'payment.requested',
  'payment.request_resolved',
  'tap.chope_posicionado',
];

export const CHECKS = {
  userCoverage: { id: 'user.enduser', targetPct: 90, question: 2 },
  dbAggCoverage: { id: 'db.aggregates', targetPct: 40, question: 3, note: 'Só spans com DB; meta sobe após tráfego P0' },
  businessActionOnTraces: { id: 'intent.traces', targetPct: 30, question: 5, note: 'Mutations com event.action no root' },
  p0ActionsInAudit: { id: 'intent.audit_p0', targetCount: 1, question: 5 },
  piiTxnNames: { id: 'cardinality.pii_names', targetCount: 0, question: 1 },
};

export function parseArgs(argv) {
  const args = { window: DEFAULTS.window, json: false, serviceName: DEFAULTS.serviceName, probe: false };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--window') args.window = argv[++i] ?? DEFAULTS.window;
    else if (a === '--service') args.serviceName = argv[++i] ?? DEFAULTS.serviceName;
    else if (a === '--json') args.json = true;
    else if (a === '--probe-fields') args.probe = true;
    else if (a === '--help' || a === '-h') args.help = true;
  }
  return args;
}

export function evaluatePct(observedPct, targetPct, { minSamples = 5, samples = 0 } = {}) {
  if (samples < minSamples) {
    return { status: 'BLOCKED', reason: `poucas amostras (${samples} < ${minSamples})` };
  }
  if (observedPct == null || Number.isNaN(observedPct)) {
    return { status: 'BLOCKED', reason: 'métrica indisponível (campo ausente?)' };
  }
  return observedPct >= targetPct
    ? { status: 'PASS', reason: `${observedPct.toFixed(1)}% ≥ ${targetPct}%` }
    : { status: 'FAIL', reason: `${observedPct.toFixed(1)}% < ${targetPct}%` };
}

export function evaluateCount(observed, target, { mode = 'min' } = {}) {
  if (observed == null || Number.isNaN(observed)) {
    return { status: 'BLOCKED', reason: 'contagem indisponível' };
  }
  if (mode === 'max') {
    return observed <= target
      ? { status: 'PASS', reason: `${observed} ≤ ${target}` }
      : { status: 'FAIL', reason: `${observed} > ${target}` };
  }
  return observed >= target
    ? { status: 'PASS', reason: `${observed} ≥ ${target}` }
    : { status: 'FAIL', reason: `${observed} < ${target}` };
}

export function overallResult(statuses) {
  if (statuses.includes('FAIL')) return 'FAIL';
  if (statuses.includes('BLOCKED')) return 'BLOCKED';
  return 'PASS';
}

function esqlPct(row) {
  if (!row) return { pct: null, samples: 0 };
  const samples = Number(row.samples ?? row.total ?? 0);
  const pct = row.pct != null ? Number(row.pct) : null;
  return { pct, samples };
}

function firstRow(result) {
  const cols = result?.columns?.map((c) => c.name) ?? [];
  const values = result?.values?.[0];
  if (!values) return null;
  const row = {};
  cols.forEach((name, i) => { row[name] = values[i]; });
  return row;
}

function allRows(result) {
  const cols = result?.columns?.map((c) => c.name) ?? [];
  return (result?.values ?? []).map((values) => {
    const row = {};
    cols.forEach((name, i) => { row[name] = values[i]; });
    return row;
  });
}

export function buildQueries({ serviceName, traces, audit, window }) {
  const range = `@timestamp >= NOW() - ${window.toUpperCase().replace(/H$/, ' hours').replace(/M$/, ' minutes').replace(/D$/, ' days')}`;
  // ES|QL prefers INTERVAL literals like 2 hours — keep simple WHERE with absolute via filter in API when needed.
  // Use WHERE @timestamp > NOW() - 2 hours pattern.
  const interval = normalizeInterval(window);
  return {
    traceVolume: `
FROM ${traces}
| WHERE @timestamp > NOW() - ${interval}
  AND service.name == "${serviceName}"
  AND kind == "Server"
| STATS samples = COUNT(*)
`.trim(),
    userCoverage: `
FROM ${traces}
| WHERE @timestamp > NOW() - ${interval}
  AND service.name == "${serviceName}"
  AND kind == "Server"
  AND url.path LIKE "/api/*"
  AND url.path NOT LIKE "/api/health*"
  AND url.path NOT LIKE "/api/ready*"
| EVAL has_user = CASE(attributes.\`enduser.id\` IS NOT NULL, 1, 0)
| STATS samples = COUNT(*), pct = 100.0 * AVG(has_user)
`.trim(),
    dbAggCoverage: `
FROM ${traces}
| WHERE @timestamp > NOW() - ${interval}
  AND service.name == "${serviceName}"
  AND kind == "Server"
  AND url.path LIKE "/api/*"
| EVAL has_db = CASE(attributes.\`app.db.statement_count\` IS NOT NULL, 1, 0)
| STATS samples = COUNT(*), pct = 100.0 * AVG(has_db)
`.trim(),
    businessActionTraces: `
FROM ${traces}
| WHERE @timestamp > NOW() - ${interval}
  AND service.name == "${serviceName}"
  AND kind == "Server"
| EVAL action = attributes.\`event.action\`
| WHERE action IS NOT NULL
  AND action NOT LIKE "http.*"
  AND action NOT LIKE "ui.*"
  AND action NOT LIKE "db.*"
| STATS samples = COUNT(*)
`.trim(),
    // Coverage of mutations that carry business action — separate query for pct.
    businessActionMutationPct: `
FROM ${traces}
| WHERE @timestamp > NOW() - ${interval}
  AND service.name == "${serviceName}"
  AND kind == "Server"
  AND attributes.\`http.request.method\` IN ("POST", "PUT", "PATCH", "DELETE")
| EVAL has_action = CASE(
    attributes.\`event.action\` IS NOT NULL
      AND attributes.\`event.action\` NOT LIKE "http.*"
      AND attributes.\`event.action\` NOT LIKE "ui.*"
      AND attributes.\`event.action\` NOT LIKE "db.*",
    1, 0)
| STATS samples = COUNT(*), pct = 100.0 * AVG(has_action)
`.trim(),
    p0AuditActions: `
FROM ${audit}
| WHERE @timestamp > NOW() - ${interval}
  AND attributes.\`event.action\` IN (${P0_ACTIONS.map((a) => `"${a}"`).join(', ')})
| STATS samples = COUNT(*) BY attributes.\`event.action\`
| SORT samples DESC
`.trim(),
    piiTxnNames: `
FROM ${traces}
| WHERE @timestamp > NOW() - ${interval}
  AND service.name == "${serviceName}"
  AND kind == "Server"
  AND name LIKE "*@*"
| STATS samples = COUNT(*) BY name
| SORT samples DESC
| LIMIT 20
`.trim(),
    probeTraceSample: `
FROM ${traces}
| WHERE @timestamp > NOW() - ${interval}
  AND service.name == "${serviceName}"
  AND kind == "Server"
| KEEP @timestamp, service.name, name, url.path, attributes
| LIMIT 1
`.trim(),
  };
}

export function normalizeInterval(window) {
  const m = String(window).trim().match(/^(\d+)\s*([hmdHMD])$/);
  if (!m) return '2 hours';
  const n = Number(m[1]);
  const unit = m[2].toLowerCase();
  if (unit === 'h') return `${n} hours`;
  if (unit === 'm') return `${n} minutes`;
  return `${n} days`;
}

async function runEsql(request, query) {
  return request('/_query', { query }, true);
}

function rangeFilter(window) {
  return { range: { '@timestamp': { gte: `now-${window}` } } };
}

/** _count/_search tolerate unmapped attribute fields (ES|QL does not). */
export async function countDocs(request, index, filters) {
  const res = await request(`/${encodeURIComponent(index)}/_count`, {
    query: { bool: { filter: filters } },
  }, true);
  if (res.error || res.httpStatus >= 400) {
    return { ok: false, count: 0, error: simplifyEsqlError(res) };
  }
  return { ok: true, count: Number(res.count ?? 0) };
}

export async function coverageByExists(request, {
  index,
  baseFilters,
  existsField,
}) {
  const total = await countDocs(request, index, baseFilters);
  if (!total.ok) return { ok: false, error: total.error, samples: 0, pct: null };
  if (total.count === 0) return { ok: true, samples: 0, pct: null };
  const withField = await countDocs(request, index, [
    ...baseFilters,
    { exists: { field: existsField } },
  ]);
  if (!withField.ok) return { ok: false, error: withField.error, samples: total.count, pct: null };
  return {
    ok: true,
    samples: total.count,
    pct: (100 * withField.count) / total.count,
    withField: withField.count,
  };
}

function serverApiFilters(serviceName, window) {
  return [
    rangeFilter(window),
    { term: { 'service.name': serviceName } },
    { term: { kind: 'Server' } },
    { wildcard: { 'url.path': '/api/*' } },
  ];
}

export async function runGate0({ request, args, log = console.log } = {}) {
  const q = buildQueries({
    serviceName: args.serviceName,
    traces: DEFAULTS.traces,
    audit: DEFAULTS.audit,
    window: args.window,
  });

  const report = {
    mode: 'brownfield',
    service: args.serviceName,
    window: args.window,
    kibana: DEFAULTS.kibana,
    dataViews: {
      traces: 'quiver-traces-dev (traces-*.otel-dev)',
      audit: 'quiver-tap-audit-dev (logs-audit*.otel-dev)',
    },
    checks: [],
    result: 'BLOCKED',
  };

  if (args.probe) {
    const sample = await runEsql(request, q.probeTraceSample);
    report.probe = {
      ok: !sample.error && !sample.httpStatus,
      error: sample.error ?? (sample.httpStatus ? `HTTP ${sample.httpStatus}` : undefined),
      columns: sample.columns?.map((c) => c.name) ?? [],
      row: firstRow(sample),
    };
  }

  const volume = await runEsql(request, q.traceVolume);
  if (volume.error || volume.httpStatus) {
    report.checks.push({
      id: 'connectivity.traces',
      status: 'BLOCKED',
      detail: volume.error?.reason ?? volume.error?.type ?? `HTTP ${volume.httpStatus}`,
      question: 0,
    });
    report.result = 'BLOCKED';
    return report;
  }
  const volRow = firstRow(volume);
  const volSamples = Number(volRow?.samples ?? 0);
  report.checks.push({
    id: 'connectivity.traces',
    status: volSamples > 0 ? 'PASS' : 'BLOCKED',
    detail: volSamples > 0 ? `${volSamples} server spans` : 'nenhum span Server — rode cenários P0 no DEV',
    samples: volSamples,
    question: 0,
  });

  const baseApi = serverApiFilters(args.serviceName, args.window);
  const userCov = await coverageByExists(request, {
    index: DEFAULTS.traces,
    baseFilters: baseApi,
    existsField: 'attributes.enduser.id',
  });
  if (!userCov.ok) {
    report.checks.push({
      id: CHECKS.userCoverage.id,
      status: 'BLOCKED',
      detail: userCov.error,
      question: 2,
      fallback: 'search/_count',
    });
  } else {
    const ev = evaluatePct(userCov.pct, CHECKS.userCoverage.targetPct, { samples: userCov.samples, minSamples: 5 });
    report.checks.push({
      id: CHECKS.userCoverage.id,
      status: ev.status,
      detail: ev.reason,
      observedPct: userCov.pct,
      targetPct: CHECKS.userCoverage.targetPct,
      samples: userCov.samples,
      question: 2,
      fallback: 'search/_count',
      esql: q.userCoverage,
    });
  }

  const dbCov = await coverageByExists(request, {
    index: DEFAULTS.traces,
    baseFilters: baseApi,
    existsField: 'attributes.app.db.statement_count',
  });
  if (!dbCov.ok) {
    report.checks.push({
      id: CHECKS.dbAggCoverage.id,
      status: 'BLOCKED',
      detail: dbCov.error,
      question: 3,
      note: CHECKS.dbAggCoverage.note,
      fallback: 'search/_count',
    });
  } else {
    const ev = evaluatePct(dbCov.pct, CHECKS.dbAggCoverage.targetPct, { samples: dbCov.samples, minSamples: 5 });
    report.checks.push({
      id: CHECKS.dbAggCoverage.id,
      status: ev.status,
      detail: ev.reason,
      observedPct: dbCov.pct,
      targetPct: CHECKS.dbAggCoverage.targetPct,
      samples: dbCov.samples,
      question: 3,
      note: CHECKS.dbAggCoverage.note,
      fallback: 'search/_count',
      esql: q.dbAggCoverage,
    });
  }

  const mutationFilters = [
    ...baseApi,
    { terms: { 'attributes.http.request.method': ['POST', 'PUT', 'PATCH', 'DELETE'] } },
  ];
  const actionCov = await coverageByExists(request, {
    index: DEFAULTS.traces,
    baseFilters: mutationFilters,
    existsField: 'attributes.event.action',
  });
  if (!actionCov.ok) {
    report.checks.push({
      id: CHECKS.businessActionOnTraces.id,
      status: 'BLOCKED',
      detail: actionCov.error,
      question: 5,
      fallback: 'search/_count',
    });
  } else {
    const ev = evaluatePct(actionCov.pct, CHECKS.businessActionOnTraces.targetPct, {
      samples: actionCov.samples,
      minSamples: 3,
    });
    report.checks.push({
      id: CHECKS.businessActionOnTraces.id,
      status: ev.status,
      detail: ev.reason,
      observedPct: actionCov.pct,
      targetPct: CHECKS.businessActionOnTraces.targetPct,
      samples: actionCov.samples,
      question: 5,
      fallback: 'search/_count',
      esql: q.businessActionMutationPct,
    });
  }

  const p0AuditCount = await countDocs(request, DEFAULTS.audit, [
    rangeFilter(args.window),
    { terms: { 'attributes.event.action': P0_ACTIONS } },
  ]);
  if (!p0AuditCount.ok) {
    report.checks.push({
      id: CHECKS.p0ActionsInAudit.id,
      status: 'BLOCKED',
      detail: p0AuditCount.error,
      question: 5,
      fallback: 'search/_count',
    });
  } else {
    const ev = evaluateCount(p0AuditCount.count, CHECKS.p0ActionsInAudit.targetCount, { mode: 'min' });
    report.checks.push({
      id: CHECKS.p0ActionsInAudit.id,
      status: ev.status,
      detail: ev.reason,
      samples: p0AuditCount.count,
      question: 5,
      fallback: 'search/_count',
      esql: q.p0AuditActions,
    });
  }

  const pii = await runEsql(request, q.piiTxnNames);
  if (pii.error || pii.httpStatus >= 400) {
    report.checks.push({
      id: CHECKS.piiTxnNames.id,
      status: 'BLOCKED',
      detail: simplifyEsqlError(pii),
      question: 1,
      esql: q.piiTxnNames,
    });
  } else {
    const rows = allRows(pii);
    const total = rows.reduce((sum, r) => sum + Number(r.samples ?? 0), 0);
    const ev = evaluateCount(total, CHECKS.piiTxnNames.targetCount, { mode: 'max' });
    report.checks.push({
      id: CHECKS.piiTxnNames.id,
      status: ev.status,
      detail: ev.reason,
      samples: total,
      offenders: rows.slice(0, 5),
      question: 1,
      esql: q.piiTxnNames,
    });
  }

  report.result = overallResult(report.checks.map((c) => c.status));
  report.next = nextActions(report);
  void log;
  return report;
}

function simplifyEsqlError(res) {
  return res.error?.reason
    ?? res.error?.message
    ?? (typeof res.error === 'string' ? res.error : null)
    ?? (res.httpStatus ? `HTTP ${res.httpStatus}` : 'erro ES|QL');
}

function nextActions(report) {
  const actions = [];
  if (report.checks.some((c) => c.id === 'connectivity.traces' && c.status !== 'PASS')) {
    actions.push('Suba obs (`npm run obs:up`), API DEV com EDOT e gere tráfego P0 (ver docs/observability/GATE0-DEV.md).');
  }
  if (report.checks.some((c) => c.status === 'BLOCKED' && c.detail?.includes('Unknown'))) {
    actions.push('Rode com --probe-fields e ajuste paths de campo (labels.* vs attributes.*).');
  }
  if (report.checks.some((c) => c.id === CHECKS.businessActionOnTraces.id && c.status === 'FAIL')) {
    actions.push('Confirme merge/deploy local da TAP-207 e execute fechar comanda / portal / caixa.');
  }
  if (report.checks.some((c) => c.id === CHECKS.p0ActionsInAudit.id && c.status !== 'PASS')) {
    actions.push('No Discover (Audit DEV), filtre attributes.event.action para as ações P0 listadas no doc.');
  }
  if (report.result === 'PASS') {
    actions.push('Gate 0 DEV ok nesta janela — registre evidência no TAP-208 e avance Gate 0 formal / P1.');
  }
  return actions;
}

function printHuman(report) {
  console.log(`# Gate 0 — ${report.service}`);
  console.log(`- Mode: ${report.mode}`);
  console.log(`- Window: last ${report.window}`);
  console.log(`- Kibana: ${report.kibana}`);
  console.log(`- Result: ${report.result}`);
  console.log('');
  console.log('| Check | Q | Status | Detail |');
  console.log('|---|---|---|---|');
  for (const c of report.checks) {
    console.log(`| ${c.id} | ${c.question ?? '-'} | ${c.status} | ${(c.detail ?? '').replace(/\|/g, '/')} |`);
  }
  if (report.next?.length) {
    console.log('\n## Next');
    for (const n of report.next) console.log(`- ${n}`);
  }
  console.log('\nDoc: docs/observability/GATE0-DEV.md');
}

export async function main(argv, { fetchImpl = fetch, log = console.log } = {}) {
  const args = parseArgs(argv);
  if (args.help) {
    log(`Usage: node scripts/observability/gate0-dev.mjs [--window 2h] [--service quiver-tap-api-dev] [--json] [--probe-fields]`);
    return { help: true };
  }
  const envFile = join(root, 'deploy', 'observability', '.env.observability');
  let env = {};
  try {
    env = readEnvFile(envFile);
  } catch {
    env = {};
  }
  const baseUrl = env.ELASTICSEARCH_URL || 'http://localhost:9200';
  assertSafeEndpoint(baseUrl, 'dev');
  const request = createRequest(baseUrl, env, fetchImpl);
  const report = await runGate0({ request, args, log });
  if (args.json) log(JSON.stringify(report, null, 2));
  else printHuman(report);
  if (report.result === 'FAIL') process.exitCode = 2;
  else if (report.result === 'BLOCKED') process.exitCode = 3;
  return report;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
