import { randomUUID } from 'node:crypto';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { trace } from '@opentelemetry/api';
import { redactObject } from './audit/redact.js';
import { summarizeRequestPayload } from './audit/request-payload.js';
import { describeHttpAction } from './audit/describe.js';
import { emitAuditEvent } from './audit/emit-audit-event.js';
import type { AuditEventInput } from './audit/emit-audit-event.js';
import { beginDbAggregateScope, flushDbAggregatesToActiveSpan, type DbAggregateState } from './journey-span.js';
import {
  applyTelemetryContext,
  enterTelemetryContext,
  resolveTelemetryFromRequest,
  runWithTelemetryContext,
  type TelemetryContext,
} from './telemetry-context.js';
import { screenForHttp } from './audit/semantic-screen.js';
import { addActionEntity, addActionFact, createActionScope, setActionLabel, settleAction, type ActionScope } from './functional/action-scope.js';
import { frasePolling, isPollingGet, POLLING_GET_PREFIXES, pollingGate, pollingKey, type PollingDecision } from './functional/polling-gate.js';
import { applyActionCatalog } from './functional/action-catalog.js';
import { ACTION_LABELS } from './functional/field-dictionary.js';
import { enrichAction, prismaEnrichmentLookup, type EnrichmentLookup } from './functional/action-enrichment.js';
import { emitFunctionalRecord } from './functional/emit-functional.js';
import { buildFunctionalDocument, type FunctionalDocument } from './functional/functional-document.js';
import { snapshotObject } from './functional/object-snapshot.js';
import { sqlCaptureMode } from './db/sql-capture-mode.js';
import { DomainError } from './domain-error.js';

/** Skip total — sem contexto de telemetria nem audit HTTP. Exportado para o portão de cobertura. */
export const SKIP_ALWAYS_PREFIXES = [
  '/uploads/',
  '/assets/',
  '/icons/',
  '/api/health',
  '/api/ready',
  '/api/audit/events',
  '/api/observability/kibana-alert',
];

/**
 * GET de atualização automática (polling): sem audit HTTP técnico; na trilha
 * funcional, um documento por pessoa + rota a cada janela (polling-gate.ts).
 */
export const SKIP_GET_ONLY_PREFIXES = POLLING_GET_PREFIXES;

/** Sem audit HTTP técnico (o documento funcional do polling é decidido à parte). */
export function shouldSkipAudit(url: string, method?: string): boolean {
  if (SKIP_ALWAYS_PREFIXES.some((p) => url.startsWith(p))) return true;
  if (isPollingGet(url, method)) return true;
  if (url.includes('.') && !url.startsWith('/api/')) return true;
  return false;
}

/** Fora da trilha funcional por completo (nem documento de polling). */
export function shouldSkipFunctional(url: string, method?: string): boolean {
  return shouldSkipAudit(url, method) && !isPollingGet(url, method);
}

// UI audit events emit their own records, so they need context even though we do
// not create a second HTTP audit event for the batch endpoint.
function shouldInitializeTelemetry(url: string, method?: string): boolean {
  // Polling still needs trusted actor/tenant for DB failures and semantic events.
  return !SKIP_ALWAYS_PREFIXES.some((prefix) => url.startsWith(prefix)) || url.startsWith('/api/audit/events');
}

/** 401 em /api/auth/me é esperado (cookie expirado ao reabrir aba). */
function shouldSkipHttpAudit(route: string, method: string, statusCode: number): boolean {
  if (route === '/api/auth/me' && method.toUpperCase() === 'GET' && statusCode === 401) {
    return true;
  }
  return false;
}

function routeTemplate(request: FastifyRequest): string {
  return request.routeOptions?.url ?? request.url.split('?')[0] ?? request.url;
}

function withHttpRoute(ctx: TelemetryContext, request: FastifyRequest): TelemetryContext {
  const httpMethod = request.method;
  const httpRoute = routeTemplate(request);
  return {
    ...ctx,
    httpMethod,
    httpRoute,
    uiScreen: screenForHttp(httpMethod, httpRoute),
  };
}

export function buildHttpAuditMetadata(
  route: string,
  body: unknown,
  responseError?: Record<string, unknown>,
): Record<string, unknown> | undefined {
  const metadata: Record<string, unknown> = {};
  const summary = summarizeRequestPayload(body);
  if (summary) {
    metadata.requestBody = summary.payload;
    metadata.payloadPolicy = { version: 1, omitted: summary.omitted, truncated: summary.truncated, identitySource: summary.identitySource };
  }
  if (responseError) metadata.responseError = responseError;
  return Object.keys(metadata).length > 0 ? metadata : undefined;
}

type AuditRequest = FastifyRequest & {
  telemetryCtx?: Awaited<ReturnType<typeof resolveTelemetryFromRequest>>;
  auditResponseError?: Record<string, unknown>;
  dbAgg?: DbAggregateState;
};

/** Trilha funcional (um documento por ação). Só com FUNCTIONAL_TRAIL=1: o merge não muda PRD. */
export function functionalTrailEnabled(): boolean {
  const flag = process.env.FUNCTIONAL_TRAIL;
  return flag === '1' || flag === 'true';
}

const MAX_OUTPUT_PAYLOAD_CHARS = 512 * 1024;

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function objectTypeForRoute(route: string, suffix: string): string {
  const segments = route.split('/').filter((s) => s && !s.startsWith(':') && s !== 'api');
  return `${segments[segments.length - 1] ?? 'resposta'}.${suffix}`;
}

/** Entrada e filtros quando o handler não declarou: corpo e query da requisição (com mascaramento). */
function fillDefaultObjects(scope: ActionScope, request: FastifyRequest, route: string): void {
  if (!scope.objects.filters && isPlainRecord(request.query) && Object.keys(request.query).length > 0) {
    scope.objects.filters = snapshotObject(request.query, objectTypeForRoute(route, 'filtros'));
  }
  if (!scope.objects.input && request.body !== undefined && request.body !== null) {
    scope.objects.input = snapshotObject(request.body, objectTypeForRoute(route, 'entrada'));
  }
}

function captureOutput(scope: ActionScope, payload: unknown, route: string, contentType: unknown): void {
  if (scope.objects.output) return;
  if (typeof payload !== 'string' || payload.length === 0) return;
  if (typeof contentType === 'string' && !contentType.includes('json')) return;
  if (payload.length > MAX_OUTPUT_PAYLOAD_CHARS) {
    // Resposta grande demais para fotografar: registra que existiu, com o tamanho.
    scope.objects.output = { type: objectTypeForRoute(route, 'saida'), data: null, truncated: true, bytes: Buffer.byteLength(payload, 'utf8') };
    return;
  }
  try {
    scope.objects.output = snapshotObject(JSON.parse(payload), objectTypeForRoute(route, 'saida'));
  } catch {
    /* resposta não-JSON: sem fotografia de saída */
  }
}

function parseResponseError(payload: unknown): Record<string, unknown> | undefined {
  if (!payload) return undefined;
  try {
    const parsed =
      typeof payload === 'string'
        ? (JSON.parse(payload) as Record<string, unknown>)
        : (payload as Record<string, unknown>);
    if (parsed && typeof parsed.error === 'string') {
      const out: Record<string, unknown> = { error: parsed.error };
      if (parsed.comandaId != null) out.comandaId = parsed.comandaId;
      if (parsed.clienteId != null) out.clienteId = parsed.clienteId;
      return out;
    }
  } catch {
    /* ignore non-JSON payloads */
  }
  return undefined;
}

/** Segmento da rota (ou nome do parâmetro) → entidade de negócio. */
const ROUTE_ENTITY: Record<string, string> = {
  comandas: 'comanda', comanda: 'comanda',
  pedidos: 'pedido', pedido: 'pedido', cozinha: 'pedido', bar: 'pedido',
  sessoes: 'caixa_sessao', sessao: 'caixa_sessao',
  produtos: 'produto', produto: 'produto',
  itens: 'item_comanda', item: 'item_comanda',
  clientes: 'cliente', cliente: 'cliente',
  movimentos: 'caixa_movimento', movimento: 'caixa_movimento',
  eventos: 'evento', evento: 'evento',
  'contas-pendentes': 'conta_pendente', conta: 'conta_pendente',
  agendas: 'agenda', agenda: 'agenda', ocorrencias: 'agenda_ocorrencia',
  cardapios: 'cardapio', opcionais: 'opcional', categorias: 'categoria',
  usuarios: 'usuario', taps: 'tap', tap: 'tap',
  trailers: 'trailer', trailer: 'trailer', pontoVenda: 'ponto_venda', 'pontos-venda': 'ponto_venda',
};

/** `/api/operacao/comandas/:id/pedidos` + `{id}` → comanda; `:pedidoId` → pedido. */
export function addRouteEntities(scope: ActionScope, route: string, params: unknown): void {
  if (!params || typeof params !== 'object') return;
  const values = params as Record<string, unknown>;
  const segments = route.split('/');
  segments.forEach((segment, i) => {
    if (!segment.startsWith(':')) return;
    const name = segment.slice(1);
    const value = values[name];
    if (typeof value !== 'string' || !value) return;
    const key = name === 'id' ? segments[i - 1] : name.replace(/Id$/, '');
    const entity = ROUTE_ENTITY[key ?? ''];
    if (entity) addActionEntity(entity, value, scope);
  });
}

/** Tipo do erro sem dado do usuário: validacao, código do Prisma/Fastify ou classe do erro. */
export function errorKind(error: unknown): string {
  if (!error || typeof error !== 'object') return 'desconhecido';
  // Regra de negócio (TAP-230): mesmo tipo da recusa devolvida pela rota (http_<status>), não o código interno.
  if (error instanceof DomainError && error.statusCode < 500) return `http_${error.statusCode}`;
  const e = error as { name?: unknown; code?: unknown; validation?: unknown; statusCode?: unknown };
  if (e.name === 'ZodError' || e.validation) return 'validacao';
  if (typeof e.code === 'string' && /^(P\d{4}|FST_[A-Z_]+|FAST_JWT_[A-Z_]+|[A-Z][A-Z0-9_]{2,})$/.test(e.code)) return e.code;
  if (typeof e.statusCode === 'number' && e.statusCode < 500) return `http_${e.statusCode}`;
  return typeof e.name === 'string' && e.name ? e.name : 'Error';
}

/** Login: quem entrou vira o autor da ação (só no documento funcional; o contexto da requisição não muda). */
export function withActionIdentity(ctx: TelemetryContext, scope: ActionScope): TelemetryContext {
  if (!scope.identity || ctx.actor.type !== 'anonymous') return ctx;
  const { actor, cervejariaId, slug } = scope.identity;
  return { ...ctx, actor, cervejariaId: ctx.cervejariaId ?? cervejariaId, slug: slug ?? ctx.slug };
}

/** Objetos padrão, entidades da rota e catálogo. Idempotente. */
function prepareFunctionalScope(scope: ActionScope, request: FastifyRequest, method: string, route: string, statusCode?: number): void {
  fillDefaultObjects(scope, request, route);
  addRouteEntities(scope, route, request.params);
  applyActionCatalog(scope, method, route, statusCode);
  // Recusa devolvida pela própria rota (reply.status(4xx)), sem exceção: o tipo vem do status.
  if (statusCode !== undefined && statusCode >= 400 && scope.labels['app.erro.tipo'] === undefined) {
    setActionLabel('app.erro.tipo', `http_${statusCode}`, scope);
  }
}

export function buildFunctionalForRequest(
  ctx: TelemetryContext,
  scope: ActionScope,
  request: FastifyRequest,
  method: string,
  route: string,
  statusCode: number,
  elapsedMs: number,
  traceId: string | undefined = trace.getActiveSpan()?.spanContext().traceId,
): FunctionalDocument {
  prepareFunctionalScope(scope, request, method, route, statusCode);
  return buildFunctionalDocument({
    ctx,
    scope,
    http: { method, route, statusCode, durationMs: Math.round(elapsedMs) },
    facts: scope.facts,
    traceId,
    captureMode: sqlCaptureMode(),
  });
}

export function registerAuditHooks(
  app: FastifyInstance,
  emit: (input: AuditEventInput) => void = emitAuditEvent,
  emitFunctional: (doc: FunctionalDocument) => void = emitFunctionalRecord,
  enrichmentLookup: EnrichmentLookup = prismaEnrichmentLookup,
  pollingDecider: { decide(key: string, failed: boolean): PollingDecision } = pollingGate,
): void {
  app.addHook('onRequest', async (request, reply) => {
    if (!shouldInitializeTelemetry(request.url, request.method)) return;

    const base = await resolveTelemetryFromRequest(request);
    // Id da ação gerado no servidor, um por requisição: o cliente (ou um proxy) pode repetir a
    // mesma requisição com o mesmo x-correlation-id, que continua como correlação (correlationId).
    const ctx = withHttpRoute(
      functionalTrailEnabled() ? { ...base, action: createActionScope(randomUUID()) } : base,
      request,
    );
    enterTelemetryContext(ctx);
    const req = request as AuditRequest;
    req.dbAgg = beginDbAggregateScope(req.dbAgg);
    applyTelemetryContext(ctx);
    req.telemetryCtx = ctx;
  });

  app.addHook('onSend', async (request, reply, payload) => {
    if (reply.statusCode >= 400) {
      const err = parseResponseError(payload);
      if (err) (request as AuditRequest).auditResponseError = err;
    }
    const scope = (request as AuditRequest).telemetryCtx?.action;
    if (scope) captureOutput(scope, payload, routeTemplate(request), reply.getHeader('content-type'));
    return payload;
  });

  // Exceção lançada (validação, regra, banco, bug): o tipo vai para a trilha; o detalhe
  // técnico fica no log técnico e no trace, ligados pelo correlationId.
  app.addHook('onError', async (request, _reply, error) => {
    const scope = (request as AuditRequest).telemetryCtx?.action;
    if (scope) setActionLabel('app.erro.tipo', errorKind(error), scope);
  });

  // Fastify executes handlers in a distinct async chain from onRequest. Re-enter
  // the stored context at the last common hook so handler logs and emitted audit
  // events inherit it as well.
  app.addHook('preHandler', async (request) => {
    if (!shouldInitializeTelemetry(request.url, request.method)) return;

    const req = request as AuditRequest;
    // routeOptions fica disponível no preHandler — reaplica a tela semântica.
    const base = req.telemetryCtx ?? (await resolveTelemetryFromRequest(request));
    const ctx = withHttpRoute(base, request);
    req.telemetryCtx = ctx;
    enterTelemetryContext(ctx);
    req.dbAgg = beginDbAggregateScope(req.dbAgg);
    applyTelemetryContext(ctx);
  });

  app.addHook('onResponse', async (request, reply) => {
    if (shouldInitializeTelemetry(request.url, request.method)) {
      const req = request as AuditRequest;
      if (req.dbAgg) beginDbAggregateScope(req.dbAgg);
      try { flushDbAggregatesToActiveSpan(); } catch { /* fail open */ }
    }

    if (shouldSkipFunctional(request.url, request.method)) return;
    const polling = isPollingGet(request.url, request.method);

    const req = request as AuditRequest;
    const ctx = req.telemetryCtx ?? (await resolveTelemetryFromRequest(request));

    const functionalRoute = routeTemplate(request);
    const functionalScope = ctx.action && functionalRoute.startsWith('/api/') ? ctx.action : undefined;
    const functionalTraceId = functionalScope ? trace.getActiveSpan()?.spanContext().traceId : undefined;
    const functionalStatus = reply.statusCode;
    const functionalElapsed = reply.elapsedTime;

    if (!polling) runWithTelemetryContext(ctx, () => {
      const method = request.method;
      const route = routeTemplate(request);
      const statusCode = reply.statusCode;
      const mutating = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method.toUpperCase());
      const isApi = route.startsWith('/api/');

      if (!isApi) return;

      if (shouldSkipHttpAudit(route, method, statusCode)) return;

      const message = describeHttpAction(method, route, statusCode);
      const outcome = statusCode >= 400 ? 'failure' : 'success';

      // Polling de alto volume já está excluído acima. Audite demais leituras
      // sem query/body, preservando rota parametrizada, resultado e duração.
      if (method.toUpperCase() === 'GET' && statusCode < 400) {
        emit({
          action: 'http.get',
          message,
          outcome,
          http: { method, route, statusCode, durationMs: Math.round(reply.elapsedTime) },
        });
        return;
      }

      if (mutating || statusCode >= 400) {
        const metadata = buildHttpAuditMetadata(route, request.body, req.auditResponseError);

        emit({
          action: `http.${method.toLowerCase()}`,
          message,
          outcome,
          http: { method, route, statusCode, durationMs: Math.round(reply.elapsedTime) },
          metadata,
        });
      }
    });

    if (functionalScope && polling) {
      const decision = pollingDecider.decide(pollingKey({
        empresa: ctx.cervejariaId ?? ctx.slug,
        actorType: ctx.actor.type,
        actorId: ctx.actor.id,
        method: request.method,
        route: functionalRoute,
      }), functionalStatus >= 400);
      if (!decision.emit) return;
      prepareFunctionalScope(functionalScope, request, request.method, functionalRoute, functionalStatus);
      setActionLabel('app.consulta.automatica', true, functionalScope);
      setActionLabel('app.consulta.omitidas', decision.omitidas, functionalScope);
      if (functionalStatus < 400) {
        addActionFact(frasePolling(ACTION_LABELS[functionalScope.name ?? ''] ?? functionalScope.name ?? 'Consulta', decision.omitidas), functionalScope);
      }
    }

    if (functionalScope) {
      // A resposta já saiu: espera o trabalho da ação que roda depois dela
      // (ex.: `void registrarTransacao(...)`) para o documento ter a frase e o SQL completos.
      await settleAction(functionalScope);
      // Empresa, sessão de caixa e cliente da comanda, para o suporte (fora do SQL da ação).
      prepareFunctionalScope(functionalScope, request, request.method, functionalRoute, functionalStatus);
      const actionCtx = withActionIdentity(ctx, functionalScope);
      await enrichAction(actionCtx, functionalScope, enrichmentLookup);
      runWithTelemetryContext(actionCtx, () => {
        emitFunctional(buildFunctionalForRequest(actionCtx, functionalScope, request, request.method, functionalRoute, functionalStatus, functionalElapsed, functionalTraceId));
      });
    }
  });
}
