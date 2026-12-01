import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildQueries,
  evaluateCount,
  evaluatePct,
  normalizeInterval,
  overallResult,
  parseArgs,
  P0_ACTIONS,
  runGate0,
} from './gate0-dev.mjs';

test('parseArgs e normalizeInterval', () => {
  assert.deepEqual(parseArgs(['--window', '4h', '--json']).window, '4h');
  assert.equal(parseArgs(['--json']).json, true);
  assert.equal(normalizeInterval('2h'), '2 hours');
  assert.equal(normalizeInterval('30m'), '30 minutes');
  assert.equal(normalizeInterval('1d'), '1 days');
});

test('evaluatePct / evaluateCount / overallResult', () => {
  assert.equal(evaluatePct(95, 90, { samples: 20 }).status, 'PASS');
  assert.equal(evaluatePct(10, 90, { samples: 20 }).status, 'FAIL');
  assert.equal(evaluatePct(100, 90, { samples: 2 }).status, 'BLOCKED');
  assert.equal(evaluateCount(5, 1, { mode: 'min' }).status, 'PASS');
  assert.equal(evaluateCount(0, 0, { mode: 'max' }).status, 'PASS');
  assert.equal(evaluateCount(3, 0, { mode: 'max' }).status, 'FAIL');
  assert.equal(overallResult(['PASS', 'PASS']), 'PASS');
  assert.equal(overallResult(['PASS', 'BLOCKED']), 'BLOCKED');
  assert.equal(overallResult(['PASS', 'FAIL', 'BLOCKED']), 'FAIL');
});

test('buildQueries inclui service e ações P0', () => {
  const q = buildQueries({
    serviceName: 'quiver-tap-api-dev',
    traces: 'traces-*.otel-dev*',
    audit: 'logs-audit*.otel-dev*',
    window: '2h',
  });
  assert.match(q.userCoverage, /quiver-tap-api-dev/);
  assert.match(q.p0AuditActions, /payment\.requested/);
  assert.ok(P0_ACTIONS.includes('tap.chope_posicionado'));
});

test('runGate0 BLOCKED quando ES responde erro de volume', async () => {
  const request = async () => ({ httpStatus: 503, error: { reason: 'cluster down' } });
  const report = await runGate0({
    request,
    args: { window: '2h', serviceName: 'quiver-tap-api-dev', json: false, probe: false },
  });
  assert.equal(report.result, 'BLOCKED');
  assert.equal(report.checks[0].id, 'connectivity.traces');
});

test('runGate0 PASS com fixtures mínimas', async () => {
  const request = async (path, body) => {
    if (path === '/_query') {
      const q = body.query;
      if (q.includes('LIKE "*@*"')) {
        return { columns: [{ name: 'name' }, { name: 'samples' }], values: [] };
      }
      return { columns: [{ name: 'samples' }], values: [[20]] };
    }
    if (path.includes('/_count')) {
      const filters = body?.query?.bool?.filter ?? [];
      const hasExists = filters.some((f) => f.exists);
      const isAudit = path.includes('logs-audit');
      if (isAudit) return { count: 3 };
      if (hasExists) return { count: 19 };
      return { count: 20 };
    }
    return { count: 0 };
  };
  const report = await runGate0({
    request,
    args: { window: '2h', serviceName: 'quiver-tap-api-dev', json: false, probe: false },
  });
  assert.equal(report.result, 'PASS', JSON.stringify(report.checks, null, 2));
});
