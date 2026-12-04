import assert from 'node:assert/strict';
import test from 'node:test';
import { context, trace, TraceFlags } from '@opentelemetry/api';
import {
  applyBusinessSpanContext,
  beginDbAggregateScope,
  flushDbAggregatesToActiveSpan,
  recordDbStatement,
  shouldMirrorActionToSpan,
} from './journey-span.js';

test('shouldMirrorActionToSpan ignora ui/http/db técnicos', () => {
  assert.equal(shouldMirrorActionToSpan('transacao.kitchen_order_created'), true);
  assert.equal(shouldMirrorActionToSpan('payment.requested'), true);
  assert.equal(shouldMirrorActionToSpan('auth.login.succeeded'), true);
  assert.equal(shouldMirrorActionToSpan('ui.click'), false);
  assert.equal(shouldMirrorActionToSpan('http.post'), false);
  assert.equal(shouldMirrorActionToSpan('db.write.completed'), false);
  assert.equal(shouldMirrorActionToSpan('db.transaction.committed'), false);
});

test('applyBusinessSpanContext grava event.action e entity no span ativo', () => {
  const attrs = new Map<string, string | number | boolean>();
  const span = {
    spanContext: () => ({
      traceId: '0'.repeat(32),
      spanId: '1'.repeat(16),
      traceFlags: TraceFlags.SAMPLED,
    }),
    setAttribute(key: string, value: string | number | boolean) {
      attrs.set(key, value);
    },
    isRecording: () => true,
  };
  const tracer = {
    startSpan: () => span,
  };
  // Minimal active span via context manager API is heavy; set via active span getter mock path:
  const previous = trace.getActiveSpan;
  (trace as { getActiveSpan: () => typeof span }).getActiveSpan = () => span as never;
  try {
    applyBusinessSpanContext({
      action: 'transacao.sale_payment_recorded',
      entityType: 'comanda',
      entityId: 'c-1',
      operation: 'comanda.fechar',
      actor: { type: 'usuario', id: 'u-1', role: 'DONO' },
    });
    assert.equal(attrs.get('event.action'), 'transacao.sale_payment_recorded');
    assert.equal(attrs.get('entity.type'), 'comanda');
    assert.equal(attrs.get('entity.id'), 'c-1');
    assert.equal(attrs.get('metadata.operation'), 'comanda.fechar');
    assert.equal(attrs.get('enduser.id'), 'u-1');
  } finally {
    (trace as { getActiveSpan: typeof previous }).getActiveSpan = previous;
  }
  void context;
  void tracer;
});

test('applyBusinessSpanContext deriva entity de metadata.comandaId', () => {
  const attrs = new Map<string, string | number | boolean>();
  const span = {
    setAttribute(key: string, value: string | number | boolean) {
      attrs.set(key, value);
    },
  };
  const previous = trace.getActiveSpan;
  (trace as { getActiveSpan: () => typeof span }).getActiveSpan = () => span as never;
  try {
    applyBusinessSpanContext({
      action: 'payment.requested',
      metadata: { comandaId: 'comanda-xyz' },
    });
    assert.equal(attrs.get('entity.type'), 'comanda');
    assert.equal(attrs.get('entity.id'), 'comanda-xyz');
  } finally {
    (trace as { getActiveSpan: typeof previous }).getActiveSpan = previous;
  }
});

test('agregados DB vão para app.db.* no span raiz', () => {
  const attrs = new Map<string, string | number | boolean>();
  const span = {
    setAttribute(key: string, value: string | number | boolean) {
      attrs.set(key, value);
    },
  };
  const previous = trace.getActiveSpan;
  (trace as { getActiveSpan: () => typeof span }).getActiveSpan = () => span as never;
  try {
    beginDbAggregateScope();
    recordDbStatement(12.4);
    recordDbStatement(7.6);
    flushDbAggregatesToActiveSpan();
    assert.equal(attrs.get('app.db.statement_count'), 2);
    assert.equal(attrs.get('app.db.time_ms'), 20);
  } finally {
    (trace as { getActiveSpan: typeof previous }).getActiveSpan = previous;
  }
});
