import assert from 'node:assert/strict';
import { test } from 'node:test';
import cookie from '@fastify/cookie';
import Fastify from 'fastify';
import { registerAuditHooks } from '../audit-hooks.js';
import { registerCorrelationContext } from '../correlation-context.js';
import { actionSpecFor, applyActionCatalog, pickPath } from './action-catalog.js';
import { addCaixaSessaoEntity, type CaixaLookup } from './caixa-entity.js';
import { addActionEntity, createActionScope, currentActionScope, recordExecution, settleAction, setActionFilters, setActionName, trackActionWork, type CapturedExecution } from './action-scope.js';
import { buildDatabaseSection, buildFunctionalDocument, readableSqlScript, routeActionName, type FunctionalDocument } from './functional-document.js';

process.env.FUNCTIONAL_TRAIL = '1';

const FAKE_BCRYPT = '$2b$10$' + 'a'.repeat(53);

function exec(text: string, values: unknown[], extra: Partial<CapturedExecution> = {}): CapturedExecution {
  return { text, values, startedAt: Date.UTC(2026, 11, 2, 10), durationMs: 1.5, outcome: 'success', connection: 'pool', rowCount: 1, ...extra };
}

test('seção de banco: texto único por comando, execuções com parâmetros, agregados e transação revertida', () => {
  const select = 'SELECT "public"."Item"."id" FROM "public"."Item" WHERE "public"."Item"."comandaId" = $1';
  const section = buildDatabaseSection([
    exec('BEGIN', [], { connection: 'transaction', tx: 1 }),
    exec('INSERT INTO "public"."Usuario" ("id","email","senhaHash") VALUES ($1,$2,$3)', ['u1', 'g@example.test', FAKE_BCRYPT], { connection: 'transaction', tx: 1 }),
    exec(select, ['c1']),
    exec(select, ['c2']),
    exec(select, ['c3'], { outcome: 'failure', error: { code: '57014', message: 'canceling statement due to statement timeout' } }),
    exec('ROLLBACK', [], { connection: 'transaction', tx: 1 }),
  ], { total: 6, dropped: 0 });

  assert.equal(section.capture, 'in_process');
  assert.equal(section.query_count, 6);
  assert.equal(section.max_repeats, 3);
  assert.equal(section.failed_count, 1);
  assert.deepEqual(section.transactions, { committed: 0, rolled_back: 1 });
  assert.deepEqual(section.tables, ['public.Usuario', 'public.Item']);
  const statements = section.statements as Array<{ ref: string; count: number; text: string }>;
  assert.equal(statements.length, 4);
  assert.equal(statements.find((s) => s.text === select)?.count, 3);
  const executions = section.executions as Array<Record<string, unknown>>;
  assert.equal(executions.length, 6);
  assert.deepEqual(executions[1].params, [
    { position: 1, type: 'string', value: 'u1' },
    { position: 2, type: 'string', value: 'g@example.test' },
    { position: 3, type: 'string', state: 'redacted' },
  ]);
  assert.equal(executions[4].outcome, 'failure');
  assert.doesNotMatch(JSON.stringify(section), /\$2b\$10\$/);
});

test('documento funcional: nome explícito, resultado rejeitado, frase de negócio e chave da ação', () => {
  const scope = createActionScope('123e4567-e89b-42d3-a456-426614174099');
  scope.name = 'comanda.lancar_itens';
  scope.nameSource = 'explicit';
  scope.facts.push('Adicionado BATATA FRITA à comanda');
  recordExecution(scope, exec('SELECT 1', []));
  const doc = buildFunctionalDocument({
    ctx: { slug: 'casa-teste', env: 'dev', cervejariaId: 'cerv-1', actor: { type: 'usuario', id: 'u1', email: 'op@example.test' }, uiScreen: 'Adicionar itens', correlationId: scope.id },
    scope,
    http: { method: 'POST', route: '/api/operacao/comandas/:id/pedidos', statusCode: 409, durationMs: 12 },
    facts: scope.facts,
    captureMode: 'driver',
  });
  assert.equal(doc.outcome, 'failure');
  assert.equal(doc.attributes['app.action.id'], scope.id);
  assert.equal(doc.attributes['app.action.name'], 'comanda.lancar_itens');
  assert.equal(doc.attributes['app.action.result'], 'rejected');
  assert.equal(doc.attributes['event.category'], 'functional');
  assert.equal(doc.message, 'Adicionado BATATA FRITA à comanda');
  const app = doc.body.app as Record<string, Record<string, unknown>>;
  assert.deepEqual(app.screen, { name: 'Adicionar itens', source: 'route_derived' });
  assert.equal(app.actor.identity_source, 'server_session');
});

test('seção de banco limitada: listas IN enormes viram contagem e o orçamento corta parâmetros, nunca a execução', () => {
  const ids = Array.from({ length: 2000 }, (_, i) => `id-${String(i).padStart(30, '0')}`);
  const inList = `SELECT "public"."Item"."id" FROM "public"."Item" WHERE "public"."Item"."comandaId" IN (${ids.map((_, i) => `$${i + 1}`).join(',')})`;
  const section = buildDatabaseSection(
    Array.from({ length: 200 }, () => exec(inList, ids)),
    { total: 200, dropped: 0 },
  );
  const executions = section.executions as Array<{ param_count: number; params_state?: string; params?: unknown[] }>;
  assert.equal(executions.length, 200);
  assert.ok(executions.every((e) => e.param_count === 2000));
  assert.equal(executions[0].params_state, 'truncated');
  assert.equal(executions[0].params?.length, 50);
  assert.equal(executions.at(-1)?.params_state, 'omitted_budget');
  assert.equal(executions.at(-1)?.params, undefined);
  assert.ok((section.executions_params_omitted as number) > 0);
  const statement = (section.statements as Array<{ text: string; statement_state: string }>)[0];
  assert.equal(statement.statement_state, 'truncated');
  assert.ok(JSON.stringify(section).length < 400 * 1024, `seção com ${JSON.stringify(section).length} bytes`);
});

test('roteiro SQL legível: valores no lugar de $n, sensíveis mascarados, ordem e transação', () => {
  const script = readableSqlScript([
    exec('BEGIN', [], { connection: 'transaction', tx: 1 }),
    exec('INSERT INTO "public"."Usuario" ("id","email","senhaHash","idade") VALUES ($1,$2,$3,$4)', ["o'neil", 'g@example.test', FAKE_BCRYPT, 42], { connection: 'transaction', tx: 1 }),
    exec('SELECT * FROM "public"."Item" WHERE "id" IN ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) LIMIT $11', [...Array.from({ length: 10 }, (_, i) => `i${i + 1}`), 5]),
    exec('ROLLBACK', [], { connection: 'transaction', tx: 1 }),
  ]);
  assert.match(script, /-- #1 · 1\.5 ms · 1 linha\(s\) · tx 1\nBEGIN;/);
  assert.match(script, /VALUES \('o''neil','g@example\.test','\[REDACTED\]',42\);/);
  assert.match(script, /IN \('i1','i2','i3','i4','i5','i6','i7','i8','i9','i10'\) LIMIT 5;/);
  assert.match(script, /-- #4 .*\nROLLBACK;$/);
  assert.doesNotMatch(script, /\$2b\$10\$/);
});

test('catálogo: nome de negócio, entidades da entrada/saída e frase sem dado pessoal', () => {
  const scope = createActionScope('a1');
  scope.objects.output = { type: 'x', data: { id: 'p9', numero: 12, status: 'EM_PREPARO', comanda: { id: 'c7', numero: 4, identificador: 'Mesa da Ana' } }, bytes: 1 };
  applyActionCatalog(scope, 'PATCH', '/api/operacao/bar/:id/status');
  assert.equal(scope.name, 'bar.avancar_pedido');
  assert.equal(scope.nameSource, 'catalog');
  assert.deepEqual(scope.entities, { comanda: ['c7'] });
  assert.equal(scope.description, 'Pedido nº 12 da comanda nº 4 em preparo no bar');

  const explicit = createActionScope('a2');
  explicit.name = 'comanda.lancar_itens';
  explicit.nameSource = 'explicit';
  explicit.objects.output = { type: 'x', data: { pedidos: [{ id: 'p1' }, { id: 'p2' }] }, bytes: 1 };
  applyActionCatalog(explicit, 'POST', '/api/operacao/comandas/:id/pedidos');
  assert.equal(explicit.name, 'comanda.lancar_itens');
  assert.deepEqual(explicit.entities, { pedido: ['p1', 'p2'] });

  assert.deepEqual(pickPath([{ produtoId: 'a' }, { produtoId: 'b' }], '[].produtoId'), ['a', 'b']);
  assert.equal(actionSpecFor('GET', '/api/operacao/caixa/')?.name, 'caixa.consultar');
});

test('entidades viram atributos filtráveis app.entity.<tipo>', () => {
  const scope = createActionScope('a3');
  addActionEntity('comanda', 'c1', scope);
  addActionEntity('pedido', 'p1', scope);
  addActionEntity('pedido', 'p2', scope);
  addActionEntity('pedido', 'p1', scope);
  const doc = buildFunctionalDocument({
    ctx: { slug: 's', env: 'dev', actor: { type: 'usuario' }, correlationId: 'a3' },
    scope,
    http: { method: 'POST', route: '/api/x', statusCode: 200, durationMs: 1 },
    facts: [],
    captureMode: 'driver',
  });
  assert.equal(doc.attributes['app.entity.comanda'], 'c1');
  assert.deepEqual(doc.attributes['app.entity.pedido'], ['p1', 'p2']);
  assert.deepEqual((doc.body.app as Record<string, unknown>).entities, { comanda: ['c1'], pedido: ['p1', 'p2'] });
});

test('settleAction espera trabalho que termina depois da resposta, com limite', async () => {
  const scope = createActionScope('a4');
  let done = false;
  trackActionWork(new Promise<void>((r) => setTimeout(() => { done = true; scope.facts.push('Caixa aberto'); r(); }, 60)), scope);
  await settleAction(scope, { quietMs: 10, maxMs: 1000 });
  assert.equal(done, true);
  assert.deepEqual(scope.facts, ['Caixa aberto']);

  const stuck = createActionScope('a5');
  trackActionWork(new Promise(() => undefined), stuck);
  const t0 = Date.now();
  await settleAction(stuck, { quietMs: 10, maxMs: 80 });
  assert.ok(Date.now() - t0 < 500);
});

test('nome derivado da rota quando o handler não declara', () => {
  assert.equal(routeActionName('GET', '/api/operacao/comandas'), 'comandas.consultar');
  assert.equal(routeActionName('POST', '/api/operacao/comandas/:id/pedidos'), 'pedidos.criar');
});

test('sem captura no driver o documento declara capture=none em vez de inventar SQL', () => {
  const section = buildDatabaseSection([], { total: 0, dropped: 0 }, 'none');
  assert.equal(section.capture, 'none');
});

test('hooks: uma ação = um documento, com filtros efetivos, saída e chave = correlationId', async () => {
  const docs: FunctionalDocument[] = [];
  const app = Fastify();
  await app.register(cookie);
  registerCorrelationContext(app);
  const lookupScopes: unknown[] = [];
  const caixaLookup: CaixaLookup = {
    comandasDosPedidos: async () => [],
    sessoesDasComandas: async (ids) => { lookupScopes.push(currentActionScope()); return ids.includes('c1') ? ['s1'] : []; },
  };
  registerAuditHooks(app, () => undefined, (doc) => docs.push(doc), caixaLookup);
  app.get('/api/operacao/comandas', async (request) => {
    setActionName('comanda.filtrar');
    const query = request.query as Record<string, string>;
    setActionFilters({ status: query.status ?? 'ABERTA', dia: query.dia }, 'ComandaFiltro');
    return [{ id: 'c1', numero: 7, cliente: { nome: 'Cliente Teste', telefone: '27999990000' } }];
  });
  app.post('/api/operacao/comandas/:id/pedidos', async () => ({ ok: true }));
  try {
    const correlationId = '123e4567-e89b-42d3-a456-426614174077';
    const res = await app.inject({ method: 'GET', url: '/api/operacao/comandas?dia=2026-12-02', headers: { 'x-correlation-id': correlationId } });
    assert.equal(res.statusCode, 200);
    await app.inject({ method: 'POST', url: '/api/operacao/comandas/c1/pedidos', payload: { itens: [{ produtoId: 'p1', quantidade: 2, observacao: 'sem cebola' }], token: 'abc' } });

    // O documento sai depois da resposta (espera o trabalho pós-resposta da ação).
    for (let i = 0; i < 100 && docs.length < 2; i += 1) await new Promise((r) => setTimeout(r, 20));
    assert.equal(docs.length, 2);
    const [listar, lancar] = docs;
    assert.equal(listar.attributes['app.action.id'], correlationId);
    assert.equal(listar.attributes['app.action.name'], 'comanda.filtrar');
    const app1 = listar.body.app as Record<string, Record<string, unknown>>;
    assert.deepEqual((app1.filters.effective as { data: unknown }).data, { status: 'ABERTA', dia: '2026-12-02' });
    const output = (app1.objects.output as { data: Array<{ numero: number }> });
    assert.equal(output.data[0].numero, 7);
    assert.deepEqual(JSON.parse(String(listar.attributes['app.payload.input'])), { status: 'ABERTA', dia: '2026-12-02' });
    assert.equal(JSON.parse(String(listar.attributes['app.payload.output']))[0].numero, 7);
    assert.equal(typeof listar.attributes['app.summary'], 'string');

    assert.equal(lancar.attributes['app.action.name'], 'comanda.lancar_itens');
    assert.equal(lancar.attributes['app.entity.comanda'], 'c1');
    // Ação de comanda leva a sessão de caixa; a consulta roda fora da ação (não entra no SQL dela).
    assert.equal(lancar.attributes['app.entity.caixa_sessao'], 's1');
    assert.equal(listar.attributes['app.entity.caixa_sessao'], undefined);
    assert.deepEqual(lookupScopes, [undefined]);
    const input = ((lancar.body.app as Record<string, Record<string, unknown>>).objects.input as { data: unknown; redacted_paths: string[] });
    assert.deepEqual(input.data, { itens: [{ produtoId: 'p1', quantidade: 2, observacao: '[REDACTED]' }], token: '[REDACTED]' });
    assert.deepEqual(input.redacted_paths, ['itens[0].observacao', 'token']);
    assert.doesNotMatch(String(lancar.attributes['app.payload.input']), /sem cebola|abc/);
  } finally {
    await app.close();
  }
});

test('caixa_sessao: pedido → comanda → sessão; respeita o que a ação já declarou; fail-open', async () => {
  const ctx = { correlationId: 'x' } as never;
  const lookup: CaixaLookup = {
    comandasDosPedidos: async (ids) => (ids.includes('p1') ? ['c9'] : []),
    sessoesDasComandas: async (ids) => (ids.includes('c9') ? ['s9'] : []),
  };

  const viaPedido = createActionScope('a');
  addActionEntity('pedido', 'p1', viaPedido);
  await addCaixaSessaoEntity(ctx, viaPedido, lookup);
  assert.deepEqual(viaPedido.entities.comanda, ['c9']);
  assert.deepEqual(viaPedido.entities.caixa_sessao, ['s9']);

  const declarada = createActionScope('b');
  addActionEntity('comanda', 'c9', declarada);
  addActionEntity('caixa_sessao', 's-handler', declarada);
  let chamadas = 0;
  await addCaixaSessaoEntity(ctx, declarada, { comandasDosPedidos: async () => [], sessoesDasComandas: async () => { chamadas += 1; return ['outra']; } });
  assert.equal(chamadas, 0);
  assert.deepEqual(declarada.entities.caixa_sessao, ['s-handler']);

  const semComanda = createActionScope('c');
  await addCaixaSessaoEntity(ctx, semComanda, { comandasDosPedidos: async () => { throw new Error('não devia'); }, sessoesDasComandas: async () => { throw new Error('não devia'); } });
  assert.equal(semComanda.entities.caixa_sessao, undefined);

  const falha = createActionScope('d');
  addActionEntity('comanda', 'c9', falha);
  await addCaixaSessaoEntity(ctx, falha, { comandasDosPedidos: async () => [], sessoesDasComandas: async () => { throw new Error('db fora'); } });
  assert.equal(falha.entities.caixa_sessao, undefined);
});
