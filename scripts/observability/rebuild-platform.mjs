import { AUDIT_ENRICH_PIPELINE, ensureAuditEnrichPipeline, ensureLogsGeoMapping, writableComponentTemplate } from './audit-enrich-pipeline.mjs';

/** Destructive data reset: call only after explicit authorization to discard current OTel history. */
export const isResettableStream = name => /^(logs|metrics|traces)-[a-zA-Z0-9_.-]+\.otel-(dev|prd|infra)$/.test(name);

// Elasticsearch 8.17.0 needs this exporter-documented compatibility mapping.
export async function ensureMetricsFingerprint(request) {
  const existing = await request('/_component_template/metrics-otel@custom');
  const component = existing.component_templates?.[0]?.component_template;
  if (!component && existing.httpStatus !== 404) throw new Error('Cannot inspect metrics custom mappings');
  const body = writableComponentTemplate(component);
  body.template ??= {};
  body.template.mappings ??= {};
  body.template.mappings.properties = { ...body.template.mappings.properties, _metric_names_hash: { type: 'keyword', time_series_dimension: true } };
  const result = await request('/_component_template/metrics-otel@custom', body, false, 'PUT');
  if (!result.acknowledged) throw new Error('Metrics fingerprint mapping failed');
}

const keyword = { type: 'keyword', ignore_above: 1024 };

/**
 * TAP-209: campos da trilha que os dashboards do Kibana leem (backend/scripts/obs/kibana-dashboards.ts)
 * mas que só existem depois do primeiro evento daquele tipo (recusa, cancelamento, login). Sem o
 * campo no índice, o ES|QL recusa a consulta e o painel quebra. Mesmo tipo do mapeamento dinâmico.
 */
export const FUNCTIONAL_DASHBOARD_FIELDS = {
  'app.erro.tipo': keyword,
  'app.cancelamento.tipo': keyword,
  'app.cancelamento.motivo': keyword,
  'app.cancelamento.quantidade': { type: 'long' },
  'app.cancelamento.valor_retirado': { type: 'float' },
  'app.login.resultado': keyword,
  'app.login.motivo': keyword,
  // Alertas (backend/scripts/obs/kibana-alerts.ts): sem o campo a regra ES|QL falha até o primeiro evento.
  'app.pedido.tempo_preparo_min': { type: 'long' },
  'app.caixa.divergencia': { type: 'float' },
  'app.caixa.esperado': { type: 'float' },
  'app.caixa.contado': { type: 'float' },
  'app.caixa.sem_contagem': { type: 'boolean' },
  // Tipo fixo de todo campo numérico/booleano: no mapeamento dinâmico cada índice diário pega o tipo do
  // primeiro valor (2026-12-05: divergencia float num dia e long no outro) e o ES|QL recusa o campo.
  'app.action.duration_ms': { type: 'long' },
  'app.database.query_count': { type: 'long' },
  'app.database.distinct_statements': { type: 'long' },
  'app.database.max_repeats': { type: 'long' },
  'app.database.failed_count': { type: 'long' },
  'app.consulta.omitidas': { type: 'long' },
  'app.consulta.automatica': { type: 'boolean' },
  'app.cancelamento.pedido_cancelado': { type: 'boolean' },
  'app.cancelamento.estoque_estornado': { type: 'boolean' },
};

export const FUNCTIONAL_MAPPINGS = {
  properties: {
    body: { properties: { structured: { type: 'flattened', ignore_above: 8191, depth_limit: 40 } } },
    // Mesmos parâmetros do `attributes` de otel@mappings num índice de logs.
    attributes: { type: 'passthrough', priority: 20, dynamic: 'true', properties: FUNCTIONAL_DASHBOARD_FIELDS },
  },
};

/** TAP-209: métricas de negócio (scope quiver-tap-business) que os dashboards leem; mesmo motivo acima. */
export const BUSINESS_METRIC_FIELDS = ['quiver.caixa.fechamentos', 'quiver.caixa.divergencia_centavos', 'quiver.vendas.valor_centavos', 'quiver.comandas.fechadas', 'quiver.transacao.total'];
export const BUSINESS_METRICS_MAPPINGS = {
  properties: {
    metrics: { type: 'passthrough', priority: 10, dynamic: 'true', properties: Object.fromEntries(BUSINESS_METRIC_FIELDS.map((f) => [f, { type: 'double', time_series_metric: 'counter' }])) },
    attributes: { type: 'passthrough', time_series_dimension: true, priority: 20, dynamic: 'true', properties: { 'quiver.caixa.com_divergencia': { ...keyword, time_series_dimension: true } } },
  },
};

const days = {
  dev: { logs: 7, metrics: 7, traces: 3 },
  prd: { logs: 14, metrics: 30, traces: 7 },
  infra: { logs: 7, metrics: 14, traces: 3 },
};
/**
 * Prazo para abrir o próximo índice, proporcional à retenção. Antes era 1 dia para tudo: em PRD
 * (um nó, ~1 GB de dados) isso dava 186 índices de poucos MB e iria a ~400 shards com a retenção
 * cheia. Cada shard custa memória do Elastic. Com prazos maiores ficam ~3 a 7 índices por tipo, e o
 * dado mais antigo fica no máximo retenção + prazo (o índice só é apagado inteiro).
 */
export function rolloverMaxAge(retentionDays) {
  if (retentionDays >= 90) return '30d';
  if (retentionDays >= 14) return '7d';
  if (retentionDays >= 7) return '3d';
  return '1d';
}

/** Teto de tamanho do índice antes do prazo; com o volume atual, quem dispara é o prazo. */
export const ROLLOVER_MAX_PRIMARY_SHARD_SIZE = '5gb';

export function ilmPolicy(spec) {
  return { policy: { phases: {
    hot: { actions: { rollover: { max_age: rolloverMaxAge(spec.retention), max_primary_shard_size: ROLLOVER_MAX_PRIMARY_SHARD_SIZE } } },
    delete: { min_age: spec.retention + 'd', actions: { delete: {} } },
  } } };
}

export function retentionSpecifications() {
  const result = [];
  for (const [namespace, types] of Object.entries(days)) for (const [type, retention] of Object.entries(types)) {
    const finalPipeline = type === 'logs' && namespace !== 'infra' ? { finalPipeline: AUDIT_ENRICH_PIPELINE } : {};
    const mappings = type === 'metrics' && namespace !== 'infra' ? { mappings: BUSINESS_METRICS_MAPPINGS } : {};
    result.push({ name: `quiver-tap-${type}-${namespace}`, type, namespace, retention, priority: 500, pattern: `${type}-*.otel-${namespace}`, ...finalPipeline, ...mappings });
  }
  // Marco Civil da Internet, art. 15: registros de acesso (IP, data e hora) guardados por 6 meses.
  result.push({ name: 'quiver-tap-audit-prd', type: 'logs', namespace: 'prd', retention: 180, priority: 510, pattern: 'logs-audit.otel-prd', finalPipeline: AUDIT_ENRICH_PIPELINE });
  // TAP-209: trilha funcional (um documento por ação). O corpo estruturado vai em
  // body.structured (flattened); ignore_above evita que um SQL longo rejeite o
  // documento inteiro (o texto continua no _source, só não é indexado).
  // Retenção de PRD: 90 dias — a trilha é a prova de negócio (fechamento de caixa, cancelamentos) e
  // ficava menos tempo que a auditoria técnica. Com o SQL fora das consultas automáticas o volume cai.
  for (const [namespace, retention] of [['dev', 7], ['prd', 90]]) {
    result.push({ name: `quiver-tap-functional-${namespace}`, type: 'logs', namespace, retention, priority: 520, pattern: `logs-functional.otel-${namespace}`, mappings: FUNCTIONAL_MAPPINGS });
  }
  return result;
}

/** Templates that set index.final_pipeline must never point at a missing pipeline. */
export async function ensureTemplateDependencies(request, specifications) {
  if (!specifications.some((spec) => spec.finalPipeline === AUDIT_ENRICH_PIPELINE)) return [];
  await ensureAuditEnrichPipeline(request);
  await ensureLogsGeoMapping(request);
  return [AUDIT_ENRICH_PIPELINE, 'logs-otel@custom'];
}

export async function planPlatformRebuild(request) {
  const inventory = await request('/_data_stream');
  if (!Array.isArray(inventory.data_streams)) throw new Error('Cannot inventory streams');
  const targets = inventory.data_streams.map(stream => stream.name).filter(isResettableStream).sort();
  const bases = {};
  for (const type of ['logs', 'metrics', 'traces']) {
    const source = await request('/_index_template/' + type + '-otel@template');
    const template = source.index_templates?.[0]?.index_template;
    if (!template?.composed_of?.includes('otel@mappings')) throw new Error('Managed OTel mappings unavailable: ' + type);
    bases[type] = template;
  }
  return { targets, bases, specifications: retentionSpecifications(), protected: 'Kibana/security/system indices and application databases are excluded' };
}

function mergeMappings(base, extra) {
  const out = structuredClone(base);
  const walk = (target, source) => {
    for (const [key, value] of Object.entries(source)) {
      if (value && typeof value === 'object' && !Array.isArray(value) && target[key] && typeof target[key] === 'object' && !('type' in value)) walk(target[key], value);
      else target[key] = structuredClone(value);
    }
  };
  walk(out, extra);
  return out;
}

/**
 * Ao compor um template, o Elasticsearch não soma as propriedades de um campo `passthrough`
 * (`attributes`, `metrics`) definido de novo: a última definição vence inteira. Para só
 * acrescentar campos, parte da definição efetiva nos component templates (a última que aparece
 * em composed_of) e soma as propriedades da spec por cima.
 */
export async function withComponentPassthrough(request, composedOf, mappings) {
  const props = mappings?.properties ?? {};
  const names = Object.keys(props).filter((k) => props[k]?.type === 'passthrough');
  if (!names.length) return mappings;
  const effective = {};
  for (const component of composedOf ?? []) {
    const found = await request('/_component_template/' + component);
    const defined = found.component_templates?.[0]?.component_template?.template?.mappings?.properties ?? {};
    for (const name of names) if (defined[name]) effective[name] = defined[name];
  }
  const out = structuredClone(mappings);
  for (const name of names) {
    const base = effective[name];
    if (base) out.properties[name] = { ...base, ...props[name], properties: { ...(base.properties ?? {}), ...(props[name].properties ?? {}) } };
  }
  return out;
}

/** Non-destructive: ILM policies and index templates only. Shared by rebuildPlatform and apply-retention.mjs. */
export async function applyRetentionTemplates(request, bases, specifications) {
  const applied = [];
  for (const spec of specifications) {
    const policy = ilmPolicy(spec);
    const policyResult = await request('/_ilm/policy/' + spec.name, policy, false, 'PUT');
    if (!policyResult.acknowledged) throw new Error('Policy failed: ' + spec.name);
    const base = bases[spec.type];
    const template = structuredClone(base.template ?? {});
    if (spec.mappings) template.mappings = mergeMappings(template.mappings ?? {}, await withComponentPassthrough(request, base.composed_of, spec.mappings));
    template.settings = { ...template.settings, index: { ...(template.settings?.index ?? {}), number_of_shards: 1, number_of_replicas: 0, refresh_interval: '10s', lifecycle: { name: spec.name }, ...(spec.finalPipeline ? { final_pipeline: spec.finalPipeline } : {}) } };
    // Preserve managed OTel mappings, TSDB settings and optional components.
    const body = { index_patterns: [spec.pattern], priority: spec.priority, composed_of: base.composed_of, data_stream: base.data_stream ?? {}, template, _meta: { owner: 'TAP-96', purpose: 'single-node bounded retention' }, ...(base.ignore_missing_component_templates ? { ignore_missing_component_templates: base.ignore_missing_component_templates } : {}) };
    const result = await request('/_index_template/' + spec.name, body, false, 'PUT');
    if (!result.acknowledged) throw new Error('Template failed: ' + spec.name);
    applied.push({ name: spec.name, retentionDaysAfterRollover: spec.retention });
  }
  return applied;
}

export async function rebuildPlatform(request, plan, authorization) {
  if (authorization !== 'DISCARD_CURRENT_OTEL_HISTORY') throw new Error('Explicit history-discard authorization required');
  if (!plan.targets.length || !plan.targets.every(isResettableStream)) throw new Error('Invalid exact stream inventory');
  await ensureMetricsFingerprint(request);
  await ensureTemplateDependencies(request, plan.specifications);
  const applied = await applyRetentionTemplates(request, plan.bases, plan.specifications);
  const deleted = [];
  for (let offset = 0; offset < plan.targets.length; offset += 20) {
    const names = plan.targets.slice(offset, offset + 20);
    // Never send a wildcard or system index to DELETE.
    if (!names.every(isResettableStream)) throw new Error('Unsafe target');
    const result = await request('/_data_stream/' + names.map(encodeURIComponent).join(','), undefined, false, 'DELETE');
    if (!result.acknowledged) throw new Error('Stream reset failed for exact inventory batch');
    deleted.push(...names);
  }
  return { applied, deleted, protected: plan.protected, physicalSegregation: 'deferred', replicas: 0, primariesPerIndex: 1 };
}
