import assert from 'node:assert/strict';
import test from 'node:test';
import { isResettableStream, retentionSpecifications, rebuildPlatform, ensureMetricsFingerprint, withComponentPassthrough, FUNCTIONAL_MAPPINGS } from './rebuild-platform.mjs';
test('reset excludes system, malformed, wildcard and unrelated streams', () => {
  assert(isResettableStream('logs-audit_customer.otel-dev'));
  for (const name of ['.kibana_8', '.security-7', '*', 'logs-*', 'logs-audit.otel-dev,.security', 'metrics-system-default', 'logs-audit.otel-production']) assert(!isResettableStream(name));
  assert.equal(retentionSpecifications().length, 12);
  const functional = retentionSpecifications().find(s => s.name === 'quiver-tap-functional-dev');
  assert.equal(functional.pattern, 'logs-functional.otel-dev');
  assert.equal(functional.mappings.properties.body.properties.structured.ignore_above, 8191);
  assert(retentionSpecifications().every(s => ['quiver-tap-audit-prd', 'quiver-tap-functional-prd'].includes(s.name) || (s.retention > 0 && s.retention <= 30)));
  assert.equal(retentionSpecifications().find(s => s.name === 'quiver-tap-functional-prd').retention, 90);
  assert.equal(retentionSpecifications().find(s => s.name === 'quiver-tap-audit-prd').retention, 180);
});
test('templates keep the fields the Kibana dashboards read (TAP-209)', () => {
  const spec = name => retentionSpecifications().find(s => s.name === name);
  const functional = spec('quiver-tap-functional-prd').mappings.properties.attributes;
  assert.equal(functional.type, 'passthrough');
  assert.equal(functional.properties['app.cancelamento.quantidade'].type, 'long');
  // Todo numérico/booleano com tipo fixo: em PRD a divergência saiu float num índice e long no outro.
  for (const [field, type] of [['app.caixa.divergencia', 'float'], ['app.caixa.esperado', 'float'], ['app.caixa.contado', 'float'], ['app.caixa.sem_contagem', 'boolean'], ['app.action.duration_ms', 'long'], ['app.database.query_count', 'long']]) {
    assert.equal(functional.properties[field].type, type, field);
  }
  for (const ns of ['dev', 'prd']) {
    const metrics = spec(`quiver-tap-metrics-${ns}`).mappings.properties;
    assert.equal(metrics.metrics.properties['quiver.caixa.fechamentos'].time_series_metric, 'counter');
    assert.equal(metrics.attributes.properties['quiver.caixa.com_divergencia'].time_series_dimension, true);
  }
  assert.equal(spec('quiver-tap-metrics-infra').mappings, undefined);
});
test('passthrough fields add to the component definition instead of replacing it', async () => {
  const components = {
    'otel@mappings': { attributes: { type: 'passthrough', priority: 20 } },
    'logs-otel@mappings': { attributes: { type: 'passthrough', priority: 20, properties: { 'http.request.body.size': { type: 'long' } } } },
  };
  const request = async (path) => {
    const props = components[path.replace('/_component_template/', '')];
    return props ? { component_templates: [{ component_template: { template: { mappings: { properties: props } } } }] } : { httpStatus: 404 };
  };
  const out = await withComponentPassthrough(request, ['otel@mappings', 'logs-otel@mappings', 'logs@custom'], FUNCTIONAL_MAPPINGS);
  assert.equal(out.properties.attributes.properties['http.request.body.size'].type, 'long');
  assert.equal(out.properties.attributes.properties['app.erro.tipo'].type, 'keyword');
  assert.equal(out.properties.body.properties.structured.type, 'flattened');
  assert.equal(FUNCTIONAL_MAPPINGS.properties.attributes.properties['http.request.body.size'], undefined);
});
test('rebuild requires explicit discard authorization before issuing requests', async () => {
  let called = false;
  await assert.rejects(rebuildPlatform(async () => { called = true; }, { targets: ['logs-audit.otel-dev'] }, ''), /authorization/);
  assert.equal(called, false);
});
test('templates retain managed components and deletion targets exact owned inventory', async () => {
  const calls = [];
  const plan = { targets: ['logs-audit.otel-dev'], specifications: retentionSpecifications().slice(0,1), bases: { logs: { composed_of: ['otel@mappings'], data_stream: {}, template: { settings: {} } } }, protected: 'system' };
  const result = await rebuildPlatform(async (...args) => { calls.push(args); return args[0].startsWith('/_component_template') && !args[3] ? { httpStatus: 404 } : { acknowledged: true }; }, plan, 'DISCARD_CURRENT_OTEL_HISTORY');
  const templateCall = calls.find(c => c[0].startsWith('/_index_template/'));
  assert.deepEqual(templateCall[1].composed_of, ['otel@mappings']);
  assert.equal(templateCall[1].template.settings.index.lifecycle.name, plan.specifications[0].name);
  assert.deepEqual(calls.filter(c => c[3] === 'DELETE').map(c => c[0]), ['/_data_stream/logs-audit.otel-dev']);
  assert.equal(result.deleted.length, 1);
});
test('metrics compatibility mapping preserves independent custom fields', async () => {
  let applied;
  await ensureMetricsFingerprint(async (path, body) => {
    if (!body) return { component_templates: [{ component_template: { template: { mappings: { properties: { existing: { type: 'keyword' } } } } } }] };
    applied = body; return { acknowledged: true };
  });
  assert.equal(applied.template.mappings.properties.existing.type, 'keyword');
  assert.equal(applied.template.mappings.properties._metric_names_hash.time_series_dimension, true);
});
