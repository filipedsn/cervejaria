import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { SpanKind, trace, type Span } from '@opentelemetry/api';
import { shouldSkipAudit } from './audit-hooks.js';

/**
 * Telemetria técnica por requisição (logs-technical e traces):
 *
 * - UM log "request completed" no fim, com método, rota parametrizada, status, duração e
 *   correlationId. Substitui o par "incoming request"/"request completed" do Fastify
 *   (desligado com `LogController({ disableRequestLogging: true })` em app.ts), que saía sem rota. Nunca loga corpo nem headers.
 *   Rotas técnicas e de atualização automática (health, polling, arquivos) seguem a mesma
 *   regra da trilha: sucesso só em debug (fora de PRD); falha (status >= 400) sempre aparece.
 * - O span de servidor HTTP ganha o nome `MÉTODO /rota/:param` e o atributo `http.route`
 *   (o instrumentation-http só sabe o método; o Fastify sabe a rota depois do roteamento).
 */

export const REQUEST_COMPLETED_MESSAGE = 'request completed';

export function requestRoute(request: FastifyRequest): string | undefined {
  const url = request.routeOptions?.url;
  return typeof url === 'string' && url ? url : undefined;
}

/** Nomeia o span de servidor ativo com a rota. Ignora spans que não são de servidor. */
export function nameServerSpan(span: Span | undefined, method: string, route: string | undefined): void {
  if (!span || !route) return;
  const kind = (span as unknown as { kind?: SpanKind }).kind;
  if (kind !== undefined && kind !== SpanKind.SERVER) return;
  span.updateName(`${method.toUpperCase()} ${route}`);
  span.setAttribute('http.route', route);
}

export type RequestCompletedLog = {
  level: 'info' | 'debug';
  fields: { method: string; route: string; statusCode: number; durationMs: number; correlationId?: string };
};

export function requestCompletedLog(request: FastifyRequest, reply: FastifyReply): RequestCompletedLog {
  const statusCode = reply.statusCode;
  const quiet = shouldSkipAudit(request.url, request.method) && statusCode < 400;
  return {
    level: quiet ? 'debug' : 'info',
    fields: {
      method: request.method,
      route: requestRoute(request) ?? '(sem rota)',
      statusCode,
      durationMs: Math.round(reply.elapsedTime),
      ...(request.correlationId ? { correlationId: request.correlationId } : {}),
    },
  };
}

export function registerRequestTelemetry(app: FastifyInstance): void {
  app.addHook('onRequest', async (request) => {
    try {
      nameServerSpan(trace.getActiveSpan(), request.method, requestRoute(request));
    } catch {
      /* fail open */
    }
  });

  app.addHook('onResponse', async (request, reply) => {
    try {
      const { level, fields } = requestCompletedLog(request, reply);
      request.log[level](fields, REQUEST_COMPLETED_MESSAGE);
    } catch {
      /* fail open */
    }
  });
}
