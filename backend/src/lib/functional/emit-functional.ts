import { logs, SeverityNumber } from '@opentelemetry/api-logs';
import type { AnyValueMap } from '@opentelemetry/api-logs';
import type { FunctionalDocument } from './functional-document.js';

/**
 * Sink da trilha funcional: logger OTLP próprio (`quiver-tap-functional`),
 * pipeline de logs sem amostragem, dataset `functional` no collector.
 * O corpo vai como mapa (body.structured no Elasticsearch), não como texto.
 */
export function emitFunctionalRecord(doc: FunctionalDocument): void {
  try {
    logs.getLogger('quiver-tap-functional', '1.0.0').emit({
      timestamp: new Date(),
      severityNumber: doc.outcome === 'failure' ? SeverityNumber.WARN : SeverityNumber.INFO,
      severityText: doc.outcome === 'failure' ? 'WARN' : 'INFO',
      body: { ...doc.body, message: doc.message } as AnyValueMap,
      attributes: doc.attributes,
    });
  } catch {
    // fail-open: a trilha nunca derruba a requisição
  }
}
