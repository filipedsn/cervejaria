import { AsyncLocalStorage } from 'node:async_hooks';
import { trace } from '@opentelemetry/api';
import type { TelemetryActor } from './telemetry-context.js';

export type BusinessSpanContext = {
  action: string;
  entityType?: string;
  entityId?: string;
  /** Optional low-cardinality operation key (e.g. comanda.itens.incluir). */
  operation?: string;
  actor?: Pick<TelemetryActor, 'id' | 'type' | 'role'>;
  metadata?: Record<string, unknown>;
};

const TECHNICAL_ACTION_PREFIXES = ['ui.', 'http.', 'db.write.', 'db.transaction.'] as const;

/** Audit/log actions that must not overwrite the root journey span. */
export function shouldMirrorActionToSpan(action: string): boolean {
  return !TECHNICAL_ACTION_PREFIXES.some((prefix) => action.startsWith(prefix));
}

function resolveEntity(
  input: BusinessSpanContext,
): { type?: string; id?: string } {
  if (input.entityType || input.entityId) {
    return { type: input.entityType, id: input.entityId };
  }
  const meta = input.metadata;
  if (!meta) return {};
  if (typeof meta.comandaId === 'string' && meta.comandaId) {
    return { type: 'comanda', id: meta.comandaId };
  }
  if (typeof meta.pedidoId === 'string' && meta.pedidoId) {
    return { type: 'PedidoOperacao', id: meta.pedidoId };
  }
  if (typeof meta.tapId === 'string' && meta.tapId) {
    return { type: 'Tap', id: meta.tapId };
  }
  return {};
}

/**
 * Enriches the active SERVER/root span with journey intent (question 5).
 * Call only after the use-case resolved action + business keys.
 * Uses Tap conventions: event.action, entity.*, metadata.operation.
 */
export function applyBusinessSpanContext(input: BusinessSpanContext): void {
  if (!shouldMirrorActionToSpan(input.action)) return;
  const span = trace.getActiveSpan();
  if (!span) return;

  span.setAttribute('event.action', input.action);
  const entity = resolveEntity(input);
  if (entity.type) span.setAttribute('entity.type', entity.type);
  if (entity.id) span.setAttribute('entity.id', entity.id);
  if (input.operation) span.setAttribute('metadata.operation', input.operation);

  if (input.actor?.id) {
    span.setAttribute('enduser.id', input.actor.id);
    if (input.actor.type) span.setAttribute('actor.type', input.actor.type);
    if (input.actor.role) span.setAttribute('enduser.role', input.actor.role);
  }
}

export type DbAggregateState = { statementCount: number; timeMs: number };

const dbAggStorage = new AsyncLocalStorage<DbAggregateState>();

/** Bind request-scoped DB counters (reuse the same object across Fastify hooks). */
export function beginDbAggregateScope(existing?: DbAggregateState): DbAggregateState {
  const agg = existing ?? { statementCount: 0, timeMs: 0 };
  dbAggStorage.enterWith(agg);
  return agg;
}

export function recordDbStatement(durationMs: number): void {
  const agg = dbAggStorage.getStore();
  if (!agg) return;
  agg.statementCount += 1;
  agg.timeMs += Math.max(0, durationMs);
}

/** Write Witix-parity aggregates onto the active root span. */
export function flushDbAggregatesToActiveSpan(): void {
  const agg = dbAggStorage.getStore();
  const span = trace.getActiveSpan();
  if (!agg || !span || agg.statementCount <= 0) return;
  span.setAttribute('app.db.statement_count', agg.statementCount);
  span.setAttribute('app.db.time_ms', Math.round(agg.timeMs));
}
