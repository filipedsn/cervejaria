import { randomUUID } from 'node:crypto';
import { redactSqlLiterals, redactSqlParams } from '../audit/sql-param-redaction.js';
import type { TelemetryContext } from '../telemetry-context.js';
import type { ActionScope, CapturedExecution, OverflowStatement } from './action-scope.js';
import { ACTION_LABELS } from './field-dictionary.js';
import { typeName } from './object-snapshot.js';
import { sqlFingerprint, sqlOperation, sqlTables } from './sql-fingerprint.js';

/**
 * UM documento funcional por ação de negócio (especificação funcional, seção 3).
 * Não depende de trace amostrado nem de commit: a ação aparece com o resultado
 * real, inclusive quando a transação foi revertida.
 */

export const MAX_STATEMENT_TEXT = 8_000;
const MAX_PARAM_STRING = 2_000;
/** Parâmetros por execução; além disso fica só a contagem (ex.: listas IN de centenas de ids). */
export const MAX_PARAMS_PER_EXECUTION = 50;
/** Orçamento (bytes JSON) para os parâmetros de todas as execuções da ação. */
export const PARAMS_BUDGET_BYTES = 128 * 1024;
/** Orçamento (bytes) para o texto de todos os comandos distintos; além disso o texto é encurtado. */
export const STATEMENTS_BUDGET_BYTES = 128 * 1024;
const STATEMENT_TEXT_OVER_BUDGET = 1_000;
/** Roteiro SQL legível (atributo app.sql.text) e objetos em JSON (app.payload.*). */
export const MAX_SQL_SCRIPT = 64 * 1024;
const MAX_BOUND_STATEMENT = 6_000;
export const MAX_PAYLOAD_TEXT = 32 * 1024;

export type FunctionalHttp = { method: string; route: string; statusCode: number; durationMs: number };

export type FunctionalDocument = {
  /** Atributos planos, filtráveis (OTLP attributes). */
  attributes: Record<string, string | number | boolean | string[]>;
  /** Corpo estruturado (OTLP body → body.structured no Elasticsearch). */
  body: Record<string, unknown>;
  message: string;
  outcome: 'success' | 'failure';
};

function paramValue(value: unknown): unknown {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString();
  if (value instanceof Uint8Array) return { $binary: { length: value.byteLength } };
  if (typeof value === 'bigint') return value.toString();
  if (typeof value === 'number') return Number.isSafeInteger(value) || !Number.isInteger(value) ? value : String(value);
  if (typeof value === 'string') return value.length > MAX_PARAM_STRING ? value.slice(0, MAX_PARAM_STRING) : value;
  if (typeof value === 'boolean') return value;
  try {
    const text = JSON.stringify(value);
    return text.length > MAX_PARAM_STRING ? text.slice(0, MAX_PARAM_STRING) : text;
  } catch {
    return { $unsupported: typeof value };
  }
}

type StatementEntry = {
  ref: string;
  fingerprint: string;
  operation: string;
  tables: string[];
  text: string;
  statement_state: 'complete' | 'literals_redacted' | 'truncated';
  count: number;
};

export type CaptureMode = 'driver' | 'none';

function sqlLiteral(value: unknown): string {
  const v = paramValue(value);
  if (v === null) return 'NULL';
  if (typeof v === 'number') return String(v);
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
  const text = typeof v === 'string' ? v : JSON.stringify(v);
  return `'${text.replace(/'/g, "''")}'`;
}

function cut(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max)} … [+${text.length - max} caracteres]` : text;
}

/**
 * Roteiro SQL para leitura humana: cada execução, na ordem, com os valores já
 * no lugar de $n (sensíveis como '[REDACTED]'). Não é para reexecutar; a forma
 * estruturada continua em body.structured.app.database.
 */
export function readableSqlScript(executions: CapturedExecution[]): string {
  const parts: string[] = [];
  let size = 0;
  for (let i = 0; i < executions.length; i += 1) {
    const e = executions[i];
    const redacted = redactSqlParams(e.text, e.values);
    const hidden = new Set(redacted.redactedPositions);
    const bound = redactSqlLiterals(e.text).text.replace(/\$(\d+)/g, (m, n: string) => {
      const pos = Number(n);
      if (pos < 1 || pos > e.values.length) return m;
      return hidden.has(pos) ? "'[REDACTED]'" : sqlLiteral(redacted.values[pos - 1]);
    });
    const meta = [`#${i + 1}`, `${e.durationMs.toFixed(1)} ms`];
    if (e.rowCount !== undefined && e.rowCount !== null) meta.push(`${e.rowCount} linha(s)`);
    if (e.tx !== undefined) meta.push(`tx ${e.tx}`);
    if (e.outcome === 'failure') meta.push(`FALHOU${e.error?.code ? ` ${e.error.code}` : ''}: ${e.error?.message ?? ''}`);
    const part = `-- ${meta.join(' · ')}\n${cut(bound.trim(), MAX_BOUND_STATEMENT)};`;
    if (size + part.length > MAX_SQL_SCRIPT) {
      parts.push(`-- … mais ${executions.length - i} comando(s) não exibidos aqui (ver body.structured.app.database)`);
      break;
    }
    parts.push(part);
    size += part.length + 2;
  }
  return parts.join('\n\n');
}

function payloadText(snapshot: { data: unknown } | undefined): string | undefined {
  if (!snapshot || snapshot.data === null || snapshot.data === undefined) return undefined;
  try {
    return cut(JSON.stringify(snapshot.data, null, 2), MAX_PAYLOAD_TEXT);
  } catch {
    return undefined;
  }
}

/**
 * Seção de banco. `detail: false` (consultas de atualização automática): só contagens,
 * operações, tabelas e tempo total — sem o texto dos comandos nem os parâmetros, que
 * repetiam ~9 KB de SQL idêntico em cada documento de polling.
 */
export function buildDatabaseSection(
  executions: CapturedExecution[],
  totals: { total: number; dropped: number; overflow?: Map<string, OverflowStatement>; overflowUntracked?: number },
  mode: CaptureMode = 'driver',
  { detail = true }: { detail?: boolean } = {},
): Record<string, unknown> {
  if (mode === 'none') {
    return { capture: 'none', capture_reason: 'PRISMA_SQL_CAPTURE != driver', system: 'postgresql', query_count: 0 };
  }
  if (!detail) return databaseSummary(executions, totals);
  const byText = new Map<string, StatementEntry>();
  const out: Array<Record<string, unknown>> = [];
  const fingerprints = new Map<string, number>();
  const tables = new Set<string>();
  const operations = new Set<string>();
  let failed = 0;
  let committed = 0;
  let rolledBack = 0;
  let paramsBytes = 0;
  let statementsBytes = 0;
  let paramsTruncated = 0;
  let paramsOmitted = 0;

  const statementFor = (text: string): StatementEntry => {
    let entry = byText.get(text);
    if (!entry) {
      const literal = redactSqlLiterals(text);
      const cap = statementsBytes >= STATEMENTS_BUDGET_BYTES ? STATEMENT_TEXT_OVER_BUDGET : MAX_STATEMENT_TEXT;
      const truncated = literal.text.length > cap;
      statementsBytes += Math.min(literal.text.length, cap);
      entry = {
        ref: `s${byText.size + 1}`,
        fingerprint: sqlFingerprint(text),
        operation: sqlOperation(text),
        tables: sqlTables(text),
        text: truncated ? literal.text.slice(0, cap) : literal.text,
        statement_state: truncated ? 'truncated' : literal.literalsRedacted ? 'literals_redacted' : 'complete',
        count: 0,
      };
      byText.set(text, entry);
    }
    return entry;
  };
  const count = (entry: StatementEntry, n: number, failures: number) => {
    entry.count += n;
    fingerprints.set(entry.fingerprint, (fingerprints.get(entry.fingerprint) ?? 0) + n);
    operations.add(entry.operation);
    entry.tables.forEach((t) => tables.add(t));
    failed += failures;
    if (entry.operation === 'COMMIT') committed += n;
    if (entry.operation === 'ROLLBACK') rolledBack += n;
  };

  executions.forEach((execution, index) => {
    const entry = statementFor(execution.text);
    count(entry, 1, execution.outcome === 'failure' ? 1 : 0);

    const paramCount = execution.values.length;
    let params: Array<Record<string, unknown>> | undefined;
    let paramsState: 'complete' | 'truncated' | 'omitted_budget' = 'complete';
    if (paramsBytes >= PARAMS_BUDGET_BYTES && paramCount > 0) {
      paramsState = 'omitted_budget';
      paramsOmitted += 1;
    } else {
      // A redação olha o SQL inteiro (coluna de cada $n), então roda antes do corte.
      const redacted = redactSqlParams(execution.text, execution.values);
      const redactedSet = new Set(redacted.redactedPositions);
      params = execution.values.slice(0, MAX_PARAMS_PER_EXECUTION).map((raw, i) => (redactedSet.has(i + 1)
        ? { position: i + 1, type: typeName(raw), state: 'redacted' }
        : { position: i + 1, type: typeName(raw), value: paramValue(redacted.values[i]) }));
      if (paramCount > MAX_PARAMS_PER_EXECUTION) { paramsState = 'truncated'; paramsTruncated += 1; }
      paramsBytes += JSON.stringify(params).length;
    }
    out.push({
      seq: index + 1,
      statement_ref: entry.ref,
      started_at: new Date(execution.startedAt).toISOString(),
      duration_ms: execution.durationMs,
      outcome: execution.outcome,
      ...(execution.rowCount !== undefined && execution.rowCount !== null ? { rows: execution.rowCount } : {}),
      ...(execution.error ? { error: execution.error } : {}),
      connection: execution.connection,
      ...(execution.tx !== undefined ? { tx: execution.tx } : {}),
      param_count: paramCount,
      ...(paramsState !== 'complete' ? { params_state: paramsState } : {}),
      ...(params ? { params } : {}),
    });
  });

  // Além do limite de detalhe: o comando e a contagem entram em statements/fingerprints/max_repeats.
  let overflowDurationMs = 0;
  for (const [text, o] of totals.overflow ?? []) {
    count(statementFor(text), o.count, o.failures);
    overflowDurationMs += o.durationMs;
  }

  const maxRepeats = Math.max(0, ...fingerprints.values());
  return {
    capture: 'in_process',
    capture_method: 'pg_driver',
    system: 'postgresql',
    query_count: totals.total,
    distinct_statements: fingerprints.size,
    max_repeats: maxRepeats,
    failed_count: failed,
    transactions: { committed, rolled_back: rolledBack },
    operations: [...operations],
    tables: [...tables],
    fingerprints: [...fingerprints.keys()],
    ...(totals.dropped > 0 ? {
      dropped_executions: totals.dropped,
      executions_detail_limit: executions.length,
      overflow_duration_ms: Math.round(overflowDurationMs),
      ...(totals.overflowUntracked ? { overflow_untracked: totals.overflowUntracked } : {}),
    } : {}),
    ...(paramsTruncated > 0 ? { executions_params_truncated: paramsTruncated } : {}),
    ...(paramsOmitted > 0 ? { executions_params_omitted: paramsOmitted } : {}),
    statements: [...byText.values()],
    executions: out,
  };
}

function databaseSummary(
  executions: CapturedExecution[],
  totals: { total: number; dropped: number; overflow?: Map<string, OverflowStatement> },
): Record<string, unknown> {
  const fingerprints = new Map<string, number>();
  const tables = new Set<string>();
  const operations = new Set<string>();
  let failed = 0;
  let durationMs = 0;
  const add = (text: string, n: number, failures: number, ms: number) => {
    const fp = sqlFingerprint(text);
    fingerprints.set(fp, (fingerprints.get(fp) ?? 0) + n);
    operations.add(sqlOperation(text));
    sqlTables(text).forEach((t) => tables.add(t));
    failed += failures;
    durationMs += ms;
  };
  for (const e of executions) add(e.text, 1, e.outcome === 'failure' ? 1 : 0, e.durationMs);
  for (const [text, o] of totals.overflow ?? []) add(text, o.count, o.failures, o.durationMs);
  return {
    capture: 'in_process',
    capture_method: 'pg_driver',
    detail: 'omitted_polling',
    system: 'postgresql',
    query_count: totals.total,
    distinct_statements: fingerprints.size,
    max_repeats: Math.max(0, ...fingerprints.values()),
    failed_count: failed,
    duration_ms: Math.round(durationMs * 10) / 10,
    operations: [...operations],
    tables: [...tables],
    fingerprints: [...fingerprints.keys()],
  };
}

const VERB: Record<string, string> = { GET: 'consultar', POST: 'criar', PUT: 'alterar', PATCH: 'alterar', DELETE: 'excluir' };

/** Nome derivado da rota quando o handler não declarou um: `<último segmento>.<verbo>`. */
export function routeActionName(method: string, route: string): string {
  const segments = route.split('?')[0].split('/').filter((s) => s && !s.startsWith(':') && s !== 'api');
  const object = segments[segments.length - 1] ?? 'raiz';
  return `${object}.${VERB[method.toUpperCase()] ?? method.toLowerCase()}`;
}

function resultFor(statusCode: number): 'accepted' | 'rejected' | 'error' {
  if (statusCode >= 500) return 'error';
  if (statusCode >= 400) return 'rejected';
  return 'accepted';
}

export function buildFunctionalDocument(input: {
  ctx: TelemetryContext;
  scope: ActionScope;
  http: FunctionalHttp;
  facts: string[];
  traceId?: string;
  now?: number;
  captureMode?: CaptureMode;
}): FunctionalDocument {
  const { ctx, scope, http } = input;
  const endedAt = input.now ?? Date.now();
  const name = scope.name ?? routeActionName(http.method, http.route);
  const nameSource = scope.name ? (scope.nameSource ?? 'explicit') : 'route';
  const result = resultFor(http.statusCode);
  const outcome = result === 'accepted' ? 'success' : 'failure';
  // Consulta de atualização automática (polling-gate): sem texto de SQL; ficam contagens e tempo.
  const polling = scope.labels['app.consulta.automatica'] === true;
  const database = buildDatabaseSection(scope.executions, {
    total: scope.totalExecutions,
    dropped: scope.droppedExecutions,
    overflow: scope.overflow,
    overflowUntracked: scope.overflowUntracked,
  }, input.captureMode, { detail: !polling });
  const screen = ctx.uiScreen;

  const factsText = input.facts.join(' · ');
  const message = factsText
    || scope.description
    || `${ACTION_LABELS[name] ?? name} · ${screen ?? http.route} · ${http.statusCode} · ${scope.totalExecutions} comando(s) SQL`;

  const body: Record<string, unknown> = {
    app: {
      action: {
        id: scope.id,
        name,
        name_source: nameSource,
        result,
        started_at: new Date(scope.startedAt).toISOString(),
        ended_at: new Date(endedAt).toISOString(),
        duration_ms: http.durationMs,
        ...(input.facts.length ? { facts: input.facts } : {}),
      },
      actor: {
        type: ctx.actor.type,
        ...(ctx.actor.id ? { id: ctx.actor.id } : {}),
        ...(ctx.actor.role ? { role: ctx.actor.role } : {}),
        ...(ctx.actor.name ? { name: ctx.actor.name } : {}),
        ...(ctx.actor.email ? { email: ctx.actor.email } : {}),
        ...(ctx.actor.clienteId ? { cliente_id: ctx.actor.clienteId } : {}),
        identity_source: 'server_session',
      },
      tenant: { ...(ctx.cervejariaId ? { id: ctx.cervejariaId } : {}), slug: ctx.slug, ...(typeof scope.labels?.['empresa.name'] === 'string' ? { name: scope.labels['empresa.name'] } : {}) },
      screen: screen ? { name: screen, source: 'route_derived' } : { source: 'unresolved' },
      integration: { method: http.method, route: http.route, status_code: http.statusCode },
      objects: {
        ...(scope.objects.input ? { input: scope.objects.input } : {}),
        ...(scope.objects.output ? { output: scope.objects.output } : {}),
      },
      ...(scope.objects.filters ? { filters: { effective: scope.objects.filters } } : {}),
      ...(Object.keys(scope.entities).length ? { entities: scope.entities } : {}),
      database,
      ...(input.traceId ? { trace: { id: input.traceId, sampled_link: true } } : {}),
      ...(ctx.correlationId ? { correlation_id: ctx.correlationId } : {}),
    },
  };

  const attributes: Record<string, string | number | boolean | string[]> = {
    'event.id': randomUUID(),
    'event.category': 'functional',
    'event.action': 'functional.action',
    'event.outcome': outcome,
    'data_stream.namespace': ctx.env,
    'app.action.id': scope.id,
    'app.action.name': name,
    'app.action.result': result,
    'app.action.duration_ms': http.durationMs,
    'app.database.query_count': scope.totalExecutions,
    'app.database.capture': String(database.capture),
    'app.database.distinct_statements': Number(database.distinct_statements ?? 0),
    'app.database.max_repeats': Number(database.max_repeats ?? 0),
    'app.database.failed_count': Number(database.failed_count ?? 0),
    'cervejaria.slug': ctx.slug,
    'actor.type': ctx.actor.type,
    'http.request.method': http.method,
    'http.route': http.route,
    'http.response.status_code': http.statusCode,
    'ui.screen': screen ?? 'unresolved',
  };
  if (scope.droppedExecutions > 0) attributes['app.database.sem_detalhe'] = scope.droppedExecutions;
  if (ctx.cervejariaId) attributes['cervejaria.id'] = ctx.cervejariaId;
  if (ctx.actor.id) attributes['user.id'] = ctx.actor.id;
  if (ctx.actor.email) attributes['user.email'] = ctx.actor.email;
  if (ctx.actor.name) attributes['user.name'] = ctx.actor.name;
  for (const [key, value] of Object.entries(scope.labels ?? {})) {
    if (Array.isArray(value)) { if (value.length) attributes[key] = value.length === 1 ? value[0] : value; } else if (value !== '') attributes[key] = value;
  }
  attributes['app.summary'] = message;
  // Uma chave por tipo: filtrar `app.entity.comanda : X` traz todas as ações daquela comanda.
  for (const [type, ids] of Object.entries(scope.entities)) {
    if (ids.length) attributes[`app.entity.${type}`] = ids.length === 1 ? ids[0] : [...ids];
  }
  const inputText = payloadText(scope.objects.input ?? scope.objects.filters);
  const outputText = payloadText(scope.objects.output);
  if (inputText) attributes['app.payload.input'] = inputText;
  if (outputText) attributes['app.payload.output'] = outputText;
  if (input.captureMode !== 'none' && scope.executions.length && !polling) {
    const extra = scope.droppedExecutions > 0
      ? `
-- + ${scope.droppedExecutions} comando(s) além do limite de detalhe: contados por texto em body.structured.app.database.statements`
      : '';
    attributes['app.sql.text'] = readableSqlScript(scope.executions) + extra;
  }
  if (ctx.correlationId) attributes.correlationId = ctx.correlationId;
  if (input.traceId) attributes.trace_id = input.traceId;

  return { attributes, body, message, outcome };
}
