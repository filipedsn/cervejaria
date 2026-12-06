import assert from 'node:assert/strict';
import { Writable } from 'node:stream';
import { test } from 'node:test';
import Fastify, { LogController, type FastifyBaseLogger } from 'fastify';
import pino from 'pino';
import { SpanKind } from '@opentelemetry/api';
import { registerCorrelationContext } from './correlation-context.js';
import { nameServerSpan, registerRequestTelemetry, REQUEST_COMPLETED_MESSAGE } from './telemetry-request.js';

function captura() {
  const linhas: Array<Record<string, unknown>> = [];
  const destino = new Writable({
    write(chunk, _enc, cb) {
      for (const l of String(chunk).split('\n').filter(Boolean)) linhas.push(JSON.parse(l));
      cb();
    },
  });
  return { linhas, logger: pino({ level: 'debug', base: null }, destino) as unknown as FastifyBaseLogger };
}

test('log técnico: UM "request completed" por requisição, com rota, status, duração e correlationId; sem corpo nem headers', async () => {
  const { linhas, logger } = captura();
  const app = Fastify({ loggerInstance: logger, logController: new LogController({ disableRequestLogging: true }) });
  registerCorrelationContext(app);
  registerRequestTelemetry(app);
  app.post('/api/operacao/comandas/:id/pedidos', async () => ({ ok: true }));
  app.get('/api/health', async () => ({ status: 'ok' }));
  app.get('/api/operacao/cozinha', async (_request, reply) => reply.status(401).send({ error: 'x' }));
  try {
    const correlationId = '123e4567-e89b-42d3-a456-426614174011';
    await app.inject({
      method: 'POST',
      url: '/api/operacao/comandas/c1/pedidos?x=1',
      headers: { 'x-correlation-id': correlationId, authorization: 'Bearer abc.def.ghi', cookie: 'token=segredo' },
      payload: { observacao: 'sem cebola' },
    });
    await app.inject({ method: 'GET', url: '/api/health' });
    await app.inject({ method: 'GET', url: '/api/operacao/cozinha' });
    await app.inject({ method: 'GET', url: '/api/rota-que-nao-existe' });

    assert.equal(linhas.filter((l) => l.msg === 'incoming request').length, 0, 'sem o par do Fastify');
    const completas = linhas.filter((l) => l.msg === REQUEST_COMPLETED_MESSAGE);
    assert.equal(completas.length, 4, 'um log por requisição');
    const [escrita, health, polling, inexistente] = completas;
    assert.equal(escrita.level, 30);
    assert.equal(escrita.method, 'POST');
    assert.equal(escrita.route, '/api/operacao/comandas/:id/pedidos');
    assert.equal(escrita.statusCode, 200);
    assert.equal(typeof escrita.durationMs, 'number');
    assert.equal(escrita.correlationId, correlationId);
    assert.doesNotMatch(JSON.stringify(completas), /sem cebola|segredo|Bearer|abc\.def|x=1/);
    // Rotas técnicas e de polling: sucesso só em debug (fora de PRD); falha sempre em info.
    assert.equal(health.level, 20);
    assert.equal(polling.level, 30);
    assert.equal(polling.statusCode, 401);
    assert.equal(inexistente.route, '(sem rota)');
    assert.equal(inexistente.statusCode, 404);
  } finally {
    await app.close();
  }
});

test('trace: span de servidor recebe nome "MÉTODO /rota" e http.route; outros spans e rota ausente ficam como estão', () => {
  const chamadas: unknown[][] = [];
  const span = (kind?: SpanKind) => ({
    kind,
    updateName: (...a: unknown[]) => { chamadas.push(['updateName', ...a]); },
    setAttribute: (...a: unknown[]) => { chamadas.push(['setAttribute', ...a]); },
  }) as never;
  nameServerSpan(span(SpanKind.SERVER), 'get', '/api/operacao/comandas/:id');
  assert.deepEqual(chamadas, [['updateName', 'GET /api/operacao/comandas/:id'], ['setAttribute', 'http.route', '/api/operacao/comandas/:id']]);
  chamadas.length = 0;
  nameServerSpan(span(SpanKind.CLIENT), 'GET', '/x');
  nameServerSpan(span(SpanKind.SERVER), 'GET', undefined);
  nameServerSpan(undefined, 'GET', '/x');
  assert.deepEqual(chamadas, []);
});
