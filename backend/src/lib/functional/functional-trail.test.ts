import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { test } from 'node:test';
import cookie from '@fastify/cookie';
import jwt from '@fastify/jwt';
import Fastify from 'fastify';
import { errorKind, registerAuditHooks, shouldSkipFunctional, withActionIdentity } from '../audit-hooks.js';
import { registerCorrelationContext } from '../correlation-context.js';
import { DomainError } from '../domain-error.js';
import { VendaInvalidaError } from '../operacao/venda.js';
import { CAIXA_FECHADO, CaixaInvalidoError } from '../operacao/caixa.js';
import { actionSpecFor, applyActionCatalog, catalogActionNames, catalogEntries, ERRO_JWT_TRADUZIDO, motivoDoErro, pickPath } from './action-catalog.js';
import { registrarFechamentoCaixa } from './caixa-trail.js';
import { screenForHttp } from '../audit/semantic-screen.js';
import { createPollingGate, frasePolling, isPollingGet, pollingKey } from './polling-gate.js';
import {
  fraseAvisoCliente, fraseCardapioTurno, fraseClienteComanda, fraseConfiguracaoOperacional, fraseEstoqueMinimo,
  fraseFechamentoCaixa, fraseOperacaoComandas, frasePrecoCardapio, fraseQuantidadeItem, fraseRemocaoChope, fraseSolicitacaoPagamentoAtendida, fraseTrocaChope,
  reais, resumoFechamentoCaixa,
} from './frases-operacao.js';
import { ACTION_LABELS, CANCEL_SCENARIOS, FIELD_DICTIONARY, KIBANA_DESCRIPTION_MAX, kibanaDescription } from './field-dictionary.js';
import { formatSemanticFact } from '../audit/semantic-fact.js';
import { entityKey, formatTransacaoDescricao } from '../transacao-log.js';
import { fraseCancelamentoItem, registrarCancelamentoComanda, registrarCancelamentoItem } from './cancelamento.js';
import { enrichAction, type EnrichmentLookup } from './action-enrichment.js';
import { registrarLogin, registrarLoginRecusado, registrarPedidoRedefinicao, registrarSenhaRedefinida } from './auth-trail.js';
import { addActionEntity, createActionScope, currentActionScope, MAX_EXECUTIONS_PER_ACTION, MAX_OVERFLOW_STATEMENTS, recordExecution, settleAction, setActionFilters, setActionName, trackActionWork, type CapturedExecution } from './action-scope.js';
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

test('hooks: uma ação = um documento, com filtros efetivos, saída e correlação = correlationId', async () => {
  const docs: FunctionalDocument[] = [];
  const app = Fastify();
  await app.register(cookie);
  registerCorrelationContext(app);
  const lookupScopes: unknown[] = [];
  const lookup: EnrichmentLookup = {
    empresaNome: async () => undefined,
    comandasDosPedidos: async () => [],
    daComanda: async (ids) => { lookupScopes.push(currentActionScope()); return ids.includes('c1') ? { sessoes: ['s1'], clientes: ['cl1'] } : { sessoes: [], clientes: [] }; },
    clientes: async () => [{ id: 'cl1', nome: 'Cliente Teste', telefone: '27999990000' }],
  };
  registerAuditHooks(app, () => undefined, (doc) => docs.push(doc), lookup);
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
    assert.equal(listar.attributes.correlationId, correlationId);
    assert.notEqual(listar.attributes['app.action.id'], correlationId, 'id da ação é gerado no servidor');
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
    assert.equal(lancar.attributes['app.entity.cliente'], 'cl1');
    assert.equal(lancar.attributes['app.cliente.nome'], 'Cliente Teste');
    assert.equal(lancar.attributes['app.cliente.telefone'], '27999990000');
    const input = ((lancar.body.app as Record<string, Record<string, unknown>>).objects.input as { data: unknown; redacted_paths: string[] });
    assert.deepEqual(input.data, { itens: [{ produtoId: 'p1', quantidade: 2, observacao: '[REDACTED]' }], token: '[REDACTED]' });
    assert.deepEqual(input.redacted_paths, ['itens[0].observacao', 'token']);
    assert.doesNotMatch(String(lancar.attributes['app.payload.input']), /sem cebola|abc/);
  } finally {
    await app.close();
  }
});

function fakeLookup(over: Partial<EnrichmentLookup> = {}): EnrichmentLookup {
  return {
    empresaNome: async (id) => (id === 'e1' ? 'Empresa Teste' : undefined),
    comandasDosPedidos: async (ids) => (ids.includes('p1') ? ['c9'] : []),
    daComanda: async (ids) => (ids.includes('c9') ? { sessoes: ['s9'], clientes: ['cl9'] } : { sessoes: [], clientes: [] }),
    clientes: async (ids) => ids.map((id) => ({ id, nome: `Nome ${id}`, telefone: id === 'cl9' ? '27900000000' : null })),
    ...over,
  };
}

test('enriquecimento: empresa, pedido → comanda → sessão e cliente; vira atributo', async () => {
  const ctx = { slug: 's', env: 'dev', actor: { type: 'usuario' }, cervejariaId: 'e1' } as never;
  const scope = createActionScope('a');
  addActionEntity('pedido', 'p1', scope);
  await enrichAction(ctx, scope, fakeLookup());
  assert.deepEqual(scope.entities.comanda, ['c9']);
  assert.deepEqual(scope.entities.caixa_sessao, ['s9']);
  assert.deepEqual(scope.entities.cliente, ['cl9']);
  assert.equal(scope.labels['empresa.name'], 'Empresa Teste');

  const doc = buildFunctionalDocument({ ctx, scope, http: { method: 'PATCH', route: '/api/operacao/bar/:id/status', statusCode: 200, durationMs: 5 }, facts: [], captureMode: 'driver' });
  assert.equal(doc.attributes['empresa.name'], 'Empresa Teste');
  assert.equal(doc.attributes['app.cliente.nome'], 'Nome cl9');
  assert.equal(doc.attributes['app.cliente.telefone'], '27900000000');
  assert.equal(((doc.body.app as Record<string, Record<string, unknown>>).tenant).name, 'Empresa Teste');
});

test('enriquecimento: sessão declarada pela ação prevalece; sem comanda não consulta; cliente sem telefone; fail-open', async () => {
  const ctx = { slug: 's', env: 'dev', actor: { type: 'usuario' } } as never;

  const declarada = createActionScope('b');
  addActionEntity('comanda', 'c9', declarada);
  addActionEntity('caixa_sessao', 's-handler', declarada);
  await enrichAction(ctx, declarada, fakeLookup());
  assert.deepEqual(declarada.entities.caixa_sessao, ['s-handler']);
  assert.deepEqual(declarada.entities.cliente, ['cl9']);

  const boom = async () => { throw new Error('não devia'); };
  const semComanda = createActionScope('c');
  await enrichAction(ctx, semComanda, fakeLookup({ comandasDosPedidos: boom, daComanda: boom, clientes: boom }));
  assert.deepEqual(semComanda.entities, {});
  assert.deepEqual(semComanda.labels, {});

  const vinculo = createActionScope('d');
  addActionEntity('cliente', 'cl2', vinculo);
  await enrichAction(ctx, vinculo, fakeLookup());
  assert.deepEqual(vinculo.labels, { 'app.cliente.nome': ['Nome cl2'] });

  const falha = createActionScope('e');
  addActionEntity('comanda', 'c9', falha);
  await enrichAction(ctx, falha, fakeLookup({ daComanda: async () => { throw new Error('db fora'); } }));
  assert.equal(falha.entities.caixa_sessao, undefined);
});

test('dicionário: toda ação tem tradução e todo atributo emitido tem rótulo', () => {
  const explicit = ['comanda.filtrar', 'comanda.consultar', 'comanda.lancar_itens'];
  const semTraducao = [...catalogActionNames(), ...explicit].filter((name) => !ACTION_LABELS[name]);
  assert.deepEqual(semTraducao, []);

  const campos = FIELD_DICTIONARY.map((f) => f.field);
  assert.equal(new Set(campos).size, campos.length, 'campo repetido no dicionário');
  assert.deepEqual(FIELD_DICTIONARY.filter((f) => kibanaDescription(f).length > KIBANA_DESCRIPTION_MAX).map((f) => f.field), [], 'descrição passa do limite do Kibana');

  const scope = createActionScope('dict');
  setScopeEverything(scope);
  const ctx = { slug: 's', env: 'dev', cervejariaId: 'e1', actor: { type: 'usuario', id: 'u1', name: 'U', email: 'u@example.invalid' }, uiScreen: 'Comanda' } as never;
  const doc = buildFunctionalDocument({ ctx, scope, http: { method: 'POST', route: '/api/operacao/comandas/:id/pedidos', statusCode: 201, durationMs: 9 }, facts: ['fato'], traceId: 't1', captureMode: 'driver' });
  const semRotulo = Object.keys(doc.attributes).map((k) => `attributes.${k}`).filter((k) => !campos.includes(k));
  assert.deepEqual(semRotulo, []);
});

function setScopeEverything(scope: ReturnType<typeof createActionScope>): void {
  scope.name = 'comanda.lancar_itens';
  scope.objects.input = { type: 'x', data: { a: 1 }, bytes: 7 } as never;
  scope.objects.output = { type: 'y', data: { b: 2 }, bytes: 7 } as never;
  recordExecution(scope, exec('SELECT 1 WHERE x = $1', ['v']));
  for (const type of ['comanda', 'caixa_sessao', 'pedido', 'produto', 'cliente', 'ponto_venda']) addActionEntity(type, `${type}1`, scope);
  scope.labels['empresa.name'] = 'Empresa';
  scope.labels['app.cliente.nome'] = ['Cliente'];
  scope.labels['app.cliente.telefone'] = ['27999990000'];
  registrarCancelamentoItem({ tipo: 'entregue', itemId: 'i1', quantidade: 1, estacao: 'BAR', motivo: 'cliente desistiu', tratamentoEstoque: 'ERRO_LANCAMENTO', estoqueEstornado: true, valorRetirado: 28.5, pedidoCancelado: true }, scope);
}

test('cancelamento de item: frase por tipo, campos filtráveis e entidades', () => {
  const base = { itemId: 'i1', produtoId: 'p1', pedidoId: 'pd1', nome: 'Porção', quantidade: 2, comandaNumero: 4, pedidoNumero: 12, estacao: 'COZINHA' };
  assert.equal(fraseCancelamentoItem({ ...base, tipo: 'imediato', nome: 'Água', estacao: null }), 'Cancelado 2× Água da comanda nº 4');
  assert.equal(fraseCancelamentoItem({ ...base, tipo: 'pendente' }), 'Solicitado cancelamento de 2× Porção da comanda nº 4; aguardando confirmação da cozinha');
  assert.equal(fraseCancelamentoItem({ ...base, tipo: 'confirmado', estacao: 'BAR', nome: 'Drink' }), 'Bar confirmou o cancelamento de 2× Drink da comanda nº 4');
  assert.equal(
    fraseCancelamentoItem({ ...base, tipo: 'entregue', quantidade: 1, motivo: 'caiu no chão', valorRetirado: 42.9, estoqueEstornado: false }),
    'Cancelado 1× Porção já entregue da comanda nº 4 (R$ 42,90 retirados) · motivo: caiu no chão · estoque não devolvido',
  );
  assert.match(fraseCancelamentoItem({ ...base, tipo: 'entregue', repetido: true, estoqueEstornado: true }), /^Repetição sem nova alteração: .*estoque devolvido$/);

  const scope = createActionScope('canc');
  registrarCancelamentoItem({ ...base, tipo: 'confirmado', pedidoCancelado: true }, scope);
  assert.deepEqual(scope.entities, { item_comanda: ['i1'], produto: ['p1'], pedido: ['pd1'] });
  assert.equal(scope.labels['app.cancelamento.tipo'], 'confirmado');
  assert.equal(scope.labels['app.cancelamento.quantidade'], 2);
  assert.equal(scope.labels['app.cancelamento.estacao'], 'cozinha');
  assert.equal(scope.labels['app.cancelamento.pedido_cancelado'], true);
  assert.equal(scope.labels['app.cancelamento.motivo'], undefined);
  assert.deepEqual(scope.facts, ['Cozinha confirmou o cancelamento de 2× Porção da comanda nº 4', 'Pedido nº 12 da comanda nº 4 cancelado: nenhum item ativo']);

  const entregue = createActionScope('ent');
  registrarCancelamentoItem({ ...base, tipo: 'entregue', motivo: '  erro do garçom ', tratamentoEstoque: 'PREPARADO_ENTREGUE_OU_PERDIDO', estoqueEstornado: false, valorRetirado: 85.8 }, entregue);
  assert.equal(entregue.labels['app.cancelamento.motivo'], 'erro do garçom');
  assert.equal(entregue.labels['app.cancelamento.estoque_estornado'], false);
  assert.equal(entregue.labels['app.cancelamento.tratamento_estoque'], 'preparado, entregue ou perdido (não volta ao estoque)');
  const doc = buildFunctionalDocument({ ctx: { slug: 's', env: 'dev', actor: { type: 'usuario' } } as never, scope: entregue, http: { method: 'DELETE', route: '/api/operacao/comandas/:comandaId/itens/:itemId', statusCode: 200, durationMs: 3 }, facts: entregue.facts, captureMode: 'driver' });
  assert.equal(doc.attributes['app.cancelamento.estoque_estornado'], false, 'false também vira atributo');
  assert.match(String(doc.body.text ?? doc.attributes['app.summary']), /motivo: erro do garçom/);

  const comanda = createActionScope('cmd');
  registrarCancelamentoComanda({ comandaNumero: 7, pedidosAguardando: 2 }, comanda);
  assert.deepEqual(comanda.facts, ['Cancelada a comanda nº 7; 2 pedido(s) aguardando a cozinha/bar confirmar o cancelamento']);
});

test('catálogo de cancelamento: pedido inteiro na estação, recusa do portal e frase de recusa', () => {
  const solicitar = createActionScope('s1');
  solicitar.objects.input = { type: 'x', data: { status: 'CANCELAMENTO_PENDENTE' }, bytes: 1 } as never;
  solicitar.objects.output = { type: 'y', data: { numero: 12, status: 'CANCELAMENTO_PENDENTE', comanda: { id: 'c1', numero: 4 } }, bytes: 1 } as never;
  applyActionCatalog(solicitar, 'PATCH', '/api/operacao/bar/:id/status');
  assert.equal(solicitar.name, 'bar.solicitar_cancelamento_pedido');
  assert.equal(solicitar.labels['app.cancelamento.tipo'], 'pedido_solicitado');
  assert.equal(solicitar.labels['app.cancelamento.estacao'], 'bar');
  assert.equal(solicitar.description, 'Pedido nº 12 da comanda nº 4 com cancelamento pendente no bar');

  const confirmar = createActionScope('s2');
  confirmar.objects.input = { type: 'x', data: { status: 'CANCELADO' }, bytes: 1 } as never;
  applyActionCatalog(confirmar, 'PATCH', '/api/operacao/cozinha/:id/status');
  assert.equal(confirmar.name, 'cozinha.confirmar_cancelamento_pedido');
  assert.equal(confirmar.labels['app.cancelamento.tipo'], 'pedido_confirmado');

  const avancar = createActionScope('s3');
  avancar.objects.input = { type: 'x', data: { status: 'PRONTO' }, bytes: 1 } as never;
  applyActionCatalog(avancar, 'PATCH', '/api/operacao/cozinha/:id/status');
  assert.equal(avancar.name, 'cozinha.avancar_pedido');
  assert.equal(avancar.labels['app.cancelamento.tipo'], undefined);

  const recusa = createActionScope('s4');
  recusa.objects.input = { type: 'x', data: { motivo: 'sem estoque' }, bytes: 1 } as never;
  applyActionCatalog(recusa, 'POST', '/api/pedidos/:id/recusar');
  assert.equal(recusa.name, 'pedido_portal.recusar');
  assert.equal(recusa.labels['app.cancelamento.motivo'], 'sem estoque');
  assert.equal(recusa.description, 'Pedido do portal recusado · motivo: sem estoque');

  const recusado = createActionScope('s5');
  recusado.objects.output = { type: 'y', data: { error: 'Este item já está em cancelamento' }, bytes: 1 } as never;
  applyActionCatalog(recusado, 'DELETE', '/api/operacao/comandas/:comandaId/itens/:itemId');
  assert.equal(recusado.description, 'Recusado: Cancelou item da comanda · Este item já está em cancelamento');
});

test('dicionário: cenários de cancelamento cobrem todos os tipos e as frases de exemplo são as reais', () => {
  const tipos = ['imediato', 'pendente', 'confirmado', 'entregue', 'pedido_solicitado', 'pedido_confirmado', 'comanda', 'recusa_portal', 'recusado', 'cancelado_pelo_cliente'];
  assert.deepEqual(CANCEL_SCENARIOS.map((c) => c.tipo).sort(), [...tipos].sort());
  assert.deepEqual(CANCEL_SCENARIOS.flatMap((c) => c.acoes).filter((a) => !ACTION_LABELS[a]), []);

  const ex = (tipo: string) => CANCEL_SCENARIOS.find((c) => c.tipo === tipo)!.exemplo;
  assert.equal(ex('imediato'), fraseCancelamentoItem({ tipo: 'imediato', itemId: 'i', nome: 'Água', quantidade: 1, comandaNumero: 4 }));
  assert.equal(ex('pendente'), fraseCancelamentoItem({ tipo: 'pendente', itemId: 'i', nome: 'Porção', quantidade: 1, comandaNumero: 4, estacao: 'COZINHA' }));
  const confirmado = createActionScope('ex');
  registrarCancelamentoItem({ tipo: 'confirmado', itemId: 'i', nome: 'Porção', quantidade: 1, comandaNumero: 4, pedidoNumero: 12, estacao: 'COZINHA', pedidoCancelado: true }, confirmado);
  assert.equal(ex('confirmado'), confirmado.facts.join(' · '));
  assert.equal(ex('entregue'), fraseCancelamentoItem({ tipo: 'entregue', itemId: 'i', nome: 'Drink', quantidade: 1, comandaNumero: 4, valorRetirado: 28.5, motivo: 'Cliente desistiu', estoqueEstornado: true }));
  const payload = { numero: 12, comanda: { numero: 4 } };
  assert.equal(ex('pedido_solicitado'), formatSemanticFact('KITCHEN_ORDER_STATUS_CHANGED', { estacao: 'COZINHA', status: 'CANCELAMENTO_PENDENTE', payload }));
  assert.equal(ex('pedido_confirmado'), formatSemanticFact('KITCHEN_ORDER_STATUS_CHANGED', { estacao: 'COZINHA', status: 'CANCELADO', payload }));
  const comanda = createActionScope('exc');
  registrarCancelamentoComanda({ comandaNumero: 3, pedidosAguardando: 1 }, comanda);
  assert.equal(ex('comanda'), comanda.facts[0]);

  const recusa = createActionScope('exr');
  recusa.objects.input = { type: 'x', data: { motivo: 'sem estoque' }, bytes: 1 } as never;
  applyActionCatalog(recusa, 'POST', '/api/pedidos/:id/recusar');
  assert.equal(ex('recusa_portal'), recusa.description);
  const recusado = createActionScope('exd');
  recusado.objects.output = { type: 'y', data: { error: 'Este item já está em cancelamento' }, bytes: 1 } as never;
  applyActionCatalog(recusado, 'DELETE', '/api/operacao/comandas/:comandaId/itens/:itemId');
  assert.equal(ex('recusado'), recusado.description);
});

/** Rotas das áreas pedidas (contas pendentes, venda avulsa, estoque, catálogo, agenda, clientes, dashboard, configurações/equipe, eventos, login/senha). */
const ROTAS_DAS_AREAS = `
POST /api/auth/login|POST /api/auth/forgot-password|POST /api/auth/reset-password|POST /api/auth/logout|GET /api/auth/me
GET /api/operacao/contas-pendentes|GET /api/operacao/contas-pendentes/resumo|POST /api/operacao/contas-pendentes/:id/pagamentos
POST /api/operacao/vendas|POST /api/vendas-avulsas
GET /api/operacao/estoque|POST /api/operacao/estoque/entrada|POST /api/operacao/estoque/saida|POST /api/operacao/estoque/ajuste|PUT /api/operacao/estoque/minimo
GET /api/operacao/cardapios|POST /api/operacao/cardapios|PUT /api/operacao/cardapios/:id|PATCH /api/operacao/cardapios/:id/ativo|DELETE /api/operacao/cardapios/:id
GET /api/cardapios|POST /api/cardapios|PUT /api/cardapios/:id|PATCH /api/cardapios/:id/ativo|DELETE /api/cardapios/:id
GET /api/operacao/produtos|POST /api/operacao/produtos|PUT /api/operacao/produtos/:id|DELETE /api/operacao/produtos/:id|PUT /api/operacao/produtos/:id/combo
POST /api/operacao/produtos/opcionais|PUT /api/operacao/produtos/categorias/:id|PUT /api/operacao/produtos/categorias/ordem
GET /api/produtos|POST /api/produtos|PUT /api/produtos/:id|PATCH /api/produtos/:id/ativo|DELETE /api/produtos/:id|POST /api/produtos/opcionais
GET /api/operacao/agenda/ocorrencias|POST /api/operacao/agenda/agendas|PATCH /api/operacao/agenda/agendas/:agendaId|POST /api/operacao/agenda/agendas/:id/arquivar
POST /api/operacao/agenda/agendamentos|POST /api/operacao/agenda/ocorrencias/:id/cancelar|POST /api/operacao/agenda/ocorrencias/:id/restaurar|POST /api/operacao/agenda/agendas/:agendaId/gerar
GET /api/clientes|GET /api/clientes/:id|POST /api/clientes|PATCH /api/clientes/:id|POST /api/clientes/:id/unir|DELETE /api/clientes/:id|POST /api/clientes/find-or-create
GET /api/operacao/dashboard|GET /api/operacao/dashboard/produtos|GET /api/cervejaria/dashboard
GET /api/usuarios|POST /api/usuarios|PATCH /api/usuarios/:id/permissoes-operacao|PATCH /api/operacao/config|PATCH /api/operacao/capacidades|POST /api/operacao/pontos-venda
PATCH /api/cervejaria/branding|PATCH /api/cervejaria/chave-pix|PATCH /api/cervejaria/operacao|PATCH /api/cervejaria/configuracao-operacional
GET /api/eventos|POST /api/eventos|PATCH /api/eventos/:id|POST /api/eventos/:id/iniciar|PATCH /api/eventos/:id/fechar|PATCH /api/eventos/:id/reabrir|DELETE /api/eventos/:id
GET /api/eventos/:eventoId/caixa|POST /api/eventos/:eventoId/caixa/abrir|POST /api/eventos/:eventoId/caixa/fechar|GET /api/eventos/:eventoId/contas-pendentes
POST /api/eventos/:eventoId/contas-pendentes/:contaId/pagamentos
`.trim().split(/[|\n]/).map((r) => r.trim()).filter(Boolean);

test('cobertura: toda rota das áreas pedidas tem nome de negócio no catálogo e tradução', () => {
  const semNome = ROTAS_DAS_AREAS.filter((r) => { const [m, route] = r.split(' '); return !actionSpecFor(m!, route!); });
  assert.deepEqual(semNome, []);
  const semTraducao = ROTAS_DAS_AREAS.map((r) => { const [m, route] = r.split(' '); return actionSpecFor(m!, route!)!.name; }).filter((n) => !ACTION_LABELS[n]);
  assert.deepEqual(semTraducao, []);
});

test('catálogo das áreas: frase com o nome do objeto, venda avulsa liga comanda e pedidos, fiado liga comanda e cliente', () => {
  const produto = createActionScope('p');
  produto.objects.output = { data: { id: 'pr1', nome: 'Chope IPA 500ml' } } as never;
  applyActionCatalog(produto, 'POST', '/api/produtos');
  assert.equal(produto.name, 'produto.criar');
  assert.equal(produto.description, 'Produto cadastrado: Chope IPA 500ml');
  assert.deepEqual(produto.entities.produto, ['pr1']);

  const cliente = createActionScope('c');
  cliente.objects.output = { data: { cliente: { id: 'cl1', nome: 'Ana Teste' }, comandasAtualizadas: [] } } as never;
  applyActionCatalog(cliente, 'PATCH', '/api/clientes/:id');
  assert.equal(cliente.description, 'Cliente alterado: Ana Teste');

  const excluir = createActionScope('x');
  applyActionCatalog(excluir, 'DELETE', '/api/eventos/:id');
  assert.equal(excluir.description, 'Evento excluído');

  const inativar = createActionScope('i');
  inativar.objects.input = { data: { ativo: false } } as never;
  inativar.objects.output = { data: { nome: 'Cardápio de inverno' } } as never;
  applyActionCatalog(inativar, 'PATCH', '/api/operacao/cardapios/:id/ativo');
  assert.equal(inativar.description, 'Cardápio desativado: Cardápio de inverno');

  const venda = createActionScope('v');
  venda.objects.input = { data: { pontoVendaId: 'pv1' } } as never;
  venda.objects.output = { data: { id: 'cm1', pedidos: [{ id: 'pd1' }, { id: 'pd2' }] } } as never;
  applyActionCatalog(venda, 'POST', '/api/operacao/vendas');
  assert.equal(venda.name, 'venda_avulsa.registrar');
  assert.deepEqual(venda.entities.comanda, ['cm1']);
  assert.deepEqual(venda.entities.pedido, ['pd1', 'pd2']);

  const fiado = createActionScope('f');
  fiado.objects.output = { data: { conta: { id: 'ct1', comanda: { id: 'cm2' }, cliente: { id: 'cl2' } }, classificacao: 'CAIXA' } } as never;
  applyActionCatalog(fiado, 'POST', '/api/operacao/contas-pendentes/:id/pagamentos');
  assert.deepEqual(fiado.entities.comanda, ['cm2']);
  assert.deepEqual(fiado.entities.cliente, ['cl2']);

  const recusa = createActionScope('r');
  recusa.objects.output = { data: { error: 'Já existe cliente com este telefone' } } as never;
  applyActionCatalog(recusa, 'POST', '/api/clientes');
  assert.equal(recusa.description, 'Recusado: Cadastrou cliente · Já existe cliente com este telefone');
});

test('login: quem entrou vira o autor; recusa e esqueci a senha sem senha nem token', () => {
  const login = createActionScope('l');
  registrarLogin({ id: 'u1', nome: 'Maria Dona', email: 'maria@example.test', papel: 'DONO', cervejariaId: 'cv1', cervejaria: { slug: 'cerv' } }, login);
  assert.deepEqual(login.facts, ['Login de Maria Dona (dono)']);
  assert.equal(login.labels['app.login.resultado'], 'entrou');
  const anon = { slug: 'unknown', env: 'dev', actor: { type: 'anonymous' } } as const;
  const ctx = withActionIdentity(anon, login);
  assert.equal(ctx.actor.name, 'Maria Dona');
  assert.equal(ctx.cervejariaId, 'cv1');
  assert.equal(ctx.slug, 'cerv');
  // Sessão já autenticada não é trocada.
  const logado = { slug: 'x', env: 'dev', actor: { type: 'usuario', id: 'u9' } } as const;
  assert.equal(withActionIdentity(logado, login), logado);

  const recusado = createActionScope('r');
  registrarLoginRecusado('credenciais_invalidas', { email: ' Fulano@Example.test ' }, recusado);
  assert.equal(recusado.facts[0], 'Recusado: Login — e-mail ou senha não conferem');
  assert.equal(recusado.labels['app.login.email'], undefined, 'e-mail digitado não vai inteiro para a trilha');
  assert.equal(recusado.labels['app.login.email_mascarado'], 'f***@e***.test');
  assert.match(String(recusado.labels['app.login.email_hash']), /^[0-9a-f]{12}$/);
  assert.deepEqual(recusado.objects.input?.data, { email: 'f***@e***.test' });
  assert.equal(recusado.identity, undefined);
  const docRecusado = buildFunctionalDocument({ ctx: { slug: 'unknown', env: 'dev', actor: { type: 'anonymous' } } as never, scope: recusado, http: { method: 'POST', route: '/api/auth/login', statusCode: 401, durationMs: 4 }, facts: recusado.facts, captureMode: 'driver' });
  assert.doesNotMatch(JSON.stringify(docRecusado), /fulano@example/i);
  const outroRecusado = createActionScope('r2');
  registrarLoginRecusado('empresa_inativa', { email: 'FULANO@example.test' }, outroRecusado);
  assert.equal(outroRecusado.labels['app.login.email_hash'], recusado.labels['app.login.email_hash'], 'mesmo e-mail, mesmo hash');
  assert.equal(outroRecusado.facts[0], 'Recusado: Login — empresa inativa');

  const naoExiste = createActionScope('n');
  registrarPedidoRedefinicao({ email: 'ninguem@example.test', emailEnviado: false }, naoExiste);
  assert.equal(naoExiste.facts[0], 'Pedido de redefinição de senha para ninguem@example.test · e-mail não cadastrado, nada enviado');
  assert.equal(naoExiste.labels['app.senha.usuario_encontrado'], false);
  assert.equal(naoExiste.labels['app.senha.email_enviado'], undefined);

  const enviado = createActionScope('e');
  registrarPedidoRedefinicao({ email: 'maria@example.test', usuarioId: 'u1', emailEnviado: true }, enviado);
  assert.match(enviado.facts[0]!, /link enviado por e-mail$/);
  assert.deepEqual(enviado.entities.usuario, ['u1']);

  const reset = createActionScope('s');
  registrarSenhaRedefinida('u1', reset);
  assert.deepEqual(reset.facts, ['Senha redefinida pelo link do e-mail']);
  const tudo = JSON.stringify([login, recusado, naoExiste, enviado, reset].map((sc) => [sc.facts, sc.labels]));
  assert.doesNotMatch(tudo, /token|senha123|\$2b\$/i);
});

test('dicionário: entidades das transações e das rotas usam o mesmo nome e todas têm rótulo', () => {
  const tipos = ['AgendaOperacional', 'Comanda', 'ConfiguracaoOperacional', 'ConfiguracaoPontoVenda', 'ContaReceber', 'Evento', 'ItemComanda',
    'MovimentoCaixaOperacao', 'OcorrenciaOperacional', 'PedidoCliente', 'Produto', 'SessaoCaixaOperacao', 'Tap', 'pedido', 'pedido_operacao'];
  const campos = new Set(FIELD_DICTIONARY.map((f) => f.field));
  const semRotulo = tipos.map((t) => `attributes.app.entity.${entityKey(t)}`).filter((f) => !campos.has(f));
  assert.deepEqual(semRotulo, []);
  assert.equal(entityKey('ContaReceber'), 'conta_pendente');
  assert.equal(entityKey('AgendaOperacional'), 'agenda');
  assert.equal(entityKey('MovimentoCaixaOperacao'), 'caixa_movimento');
  assert.ok(campos.has('attributes.correlationId'));
});

test('exceções: frase de recusa/falha vale fora do catálogo, traduz erro técnico e o tipo do erro não carrega dado', () => {
  const semCatalogo = createActionScope('a');
  semCatalogo.objects.output = { data: { error: 'Comanda não encontrada' } } as never;
  applyActionCatalog(semCatalogo, 'POST', '/api/rota/sem/catalogo', 404);
  assert.equal(semCatalogo.description, 'Recusado · Comanda não encontrada');

  const limite = createActionScope('b');
  limite.objects.output = { data: { statusCode: 429, error: 'Too Many Requests', message: 'Rate limit exceeded' } } as never;
  applyActionCatalog(limite, 'POST', '/api/auth/login', 429);
  assert.equal(limite.description, 'Recusado: Entrou no sistema · muitas tentativas seguidas (limite de segurança)');

  const falha = createActionScope('c');
  falha.objects.output = { data: { error: 'Erro interno do servidor' } } as never;
  applyActionCatalog(falha, 'POST', '/api/operacao/vendas', 500);
  assert.equal(falha.description, 'Falhou: Registrou venda avulsa (sem comanda aberta) · Erro interno do servidor');

  const semCorpo = createActionScope('d');
  applyActionCatalog(semCorpo, 'DELETE', '/api/clientes/:id', 403);
  assert.equal(semCorpo.description, 'Recusado: Excluiu cliente · HTTP 403');

  // Sucesso com "message" não vira recusa; frase de sucesso não aparece em ação recusada.
  const ok = createActionScope('e');
  ok.objects.output = { data: { message: 'Senha redefinida com sucesso.' } } as never;
  applyActionCatalog(ok, 'POST', '/api/auth/reset-password', 200);
  assert.equal(ok.description, undefined);

  assert.equal(errorKind(Object.assign(new Error('x'), { name: 'ZodError' })), 'validacao');
  assert.equal(errorKind({ code: 'P2002', message: 'Unique constraint failed on telefone 27999990000' }), 'P2002');
  assert.equal(errorKind(Object.assign(new Error('Telefone 2799 já usado'), { statusCode: 409 })), 'http_409');
  assert.equal(errorKind(new TypeError('cannot read x of undefined')), 'TypeError');
  // TAP-230: erro de domínio mantém o tipo da recusa de regra (http_<status>), não o código interno.
  assert.equal(errorKind(new DomainError('COMANDA_FECHADA', 409, 'Esta comanda já foi fechada')), 'http_409');
  assert.equal(errorKind(new VendaInvalidaError('Informe como o cliente pagou')), 'http_400');
  assert.equal(errorKind(new CaixaInvalidoError('Abra o caixa antes de registrar vendas', 400, CAIXA_FECHADO)), 'http_400');
});

test('TAP-230: DomainError gera o mesmo documento de recusa que o erro com statusCode que ele substitui', async () => {
  const docs: FunctionalDocument[] = [];
  const app = Fastify();
  await app.register(cookie);
  registerCorrelationContext(app);
  registerAuditHooks(app, () => undefined, (doc) => docs.push(doc), fakeLookup());
  // Mesmo formato de resposta do tratador central (app.ts) para erro com status.
  app.setErrorHandler((error: { statusCode?: number; message: string }, _request, reply) => reply.status(error.statusCode ?? 500).send({ error: error.message }));
  app.post('/api/operacao/comandas/:id/pedidos', async (request) => {
    const { id } = request.params as { id: string };
    if (id === 'legado') throw Object.assign(new Error('Esta comanda já foi fechada'), { statusCode: 409 });
    throw new DomainError('COMANDA_FECHADA', 409, 'Esta comanda já foi fechada');
  });
  app.post('/api/operacao/vendas', async () => {
    throw new CaixaInvalidoError('Abra o caixa antes de registrar vendas', 400, CAIXA_FECHADO);
  });
  try {
    await app.inject({ method: 'POST', url: '/api/operacao/comandas/legado/pedidos', payload: { itens: [] } });
    await app.inject({ method: 'POST', url: '/api/operacao/comandas/dominio/pedidos', payload: { itens: [] } });
    await app.inject({ method: 'POST', url: '/api/operacao/vendas', payload: { itens: [] } });
    for (let i = 0; i < 100 && docs.length < 3; i += 1) await new Promise((r) => setTimeout(r, 20));
    const [legado, dominio, caixa] = docs;
    for (const campo of ['app.erro.tipo', 'app.summary', 'app.action.name', 'app.action.result', 'http.response.status_code']) {
      assert.equal(dominio.attributes[campo], legado.attributes[campo], campo);
    }
    assert.equal(dominio.attributes['app.erro.tipo'], 'http_409');
    assert.match(String(dominio.attributes['app.summary']), /^Recusado: .* · Esta comanda já foi fechada$/);
    assert.equal(caixa.attributes['app.erro.tipo'], 'http_400');
    assert.match(String(caixa.attributes['app.summary']), /^Recusado: .* · Abra o caixa antes de registrar vendas$/);
  } finally {
    await app.close();
  }
});

test('portal e modo evento: nomes de negócio e cancelamento pelo cliente', () => {
  const pedido = createActionScope('p');
  pedido.objects.output = { data: { id: 'cm1', numero: 7 } } as never;
  applyActionCatalog(pedido, 'POST', '/api/public/cervejarias/:slug/pontos-venda/:pontoVendaId/comanda/pedidos', 201);
  assert.equal(pedido.name, 'portal.fazer_pedido');
  assert.deepEqual(pedido.entities.comanda, ['cm1']);

  const conta = createActionScope('c');
  conta.objects.output = { data: { pendente: true } } as never;
  applyActionCatalog(conta, 'POST', '/api/public/cervejarias/:slug/pontos-venda/:pontoVendaId/comanda/solicitar-pagamento', 200);
  assert.equal(conta.description, 'Cliente pediu a conta pelo portal');

  const cancel = createActionScope('x');
  applyActionCatalog(cancel, 'POST', '/api/public/cliente/pedidos/:id/cancelar', 200);
  assert.equal(cancel.labels['app.cancelamento.tipo'], 'cancelado_pelo_cliente');
  assert.equal(cancel.description, 'Cliente cancelou o pedido pelo portal');
});

test('exceções: recusa devolvida pela rota (sem exceção) também leva o tipo do erro; exceção lançada mantém o seu', async () => {
  const docs: FunctionalDocument[] = [];
  const app = Fastify();
  await app.register(cookie);
  registerCorrelationContext(app);
  registerAuditHooks(app, () => undefined, (doc) => docs.push(doc), fakeLookup());
  app.post('/api/operacao/comandas/:id/pagamentos', async (_request, reply) => reply.status(409).send({ error: 'Esta comanda já foi fechada' }));
  app.post('/api/operacao/caixa/movimentos', async () => { throw Object.assign(new Error('Valor inválido'), { name: 'ZodError' }); });
  try {
    await app.inject({ method: 'POST', url: '/api/operacao/comandas/c1/pagamentos', payload: { pagamentos: [] } });
    await app.inject({ method: 'POST', url: '/api/operacao/caixa/movimentos', payload: { valor: 0 } });
    for (let i = 0; i < 100 && docs.length < 2; i += 1) await new Promise((r) => setTimeout(r, 20));
    const [regra, validacao] = docs;
    assert.equal(regra.attributes['app.erro.tipo'], 'http_409');
    assert.match(String(regra.attributes['app.summary']), /^Recusado: .* · Esta comanda já foi fechada/);
    assert.equal(validacao.attributes['app.erro.tipo'], 'validacao');
  } finally {
    await app.close();
  }
});

test('balcão: confirmação de pedido servido diz quantos pedidos e liga os pedidos', () => {
  const scope = createActionScope('balcao');
  scope.objects.input = { data: { pedidoIds: ['pd1', 'pd2'] } } as never;
  scope.objects.output = { data: { atendidos: ['pd1'] } } as never;
  applyActionCatalog(scope, 'POST', '/api/operacao/comandas/:id/atendimento-balcao', 200);
  assert.equal(scope.name, 'comanda.atender_balcao');
  assert.equal(scope.description, 'Balcão confirmou 1 pedido(s) servido(s) sem preparo');
  assert.deepEqual(scope.entities.pedido, ['pd1']);

  const nada = createActionScope('balcao2');
  nada.objects.input = { data: { pedidoIds: ['pd1'] } } as never;
  nada.objects.output = { data: { atendidos: [] } } as never;
  applyActionCatalog(nada, 'POST', '/api/operacao/comandas/:id/atendimento-balcao', 200);
  assert.equal(nada.description, 'Nenhum pedido a confirmar no balcão (já servido ou cancelado)');
});

test('frases de transação: pedido do portal com número da comanda, pagamento sem jargão, logout', () => {
  assert.equal(formatTransacaoDescricao('PORTAL_PEDIDO_CRIADO', { comandaId: 'cm1', numero: 32, pedidoNumero: 140 }), 'Pedido nº 140 feito pelo portal na comanda nº 32');
  assert.equal(formatTransacaoDescricao('PORTAL_PEDIDO_CRIADO', { comandaId: 'cm1' }), 'Pedido feito pelo portal — comanda cm1');
  assert.equal(formatTransacaoDescricao('SALE_PAYMENT_RECORDED', { pagamentos: [{ forma: 'PIX', valor: 31 }] }), 'Pagamento recebido (PIX R$ 31,00)');
  const logout = createActionScope('logout');
  applyActionCatalog(logout, 'POST', '/api/auth/logout', 200);
  assert.equal(logout.description, 'Saiu do sistema (sessão encerrada neste aparelho)');
});

test('frases das escritas que saíam genéricas: tap, cardápio, preço, cliente, aviso, conta, mínimo, quantidade, configuração', () => {
  assert.equal(fraseTrocaChope(3, null, 'IPA'), 'Tap 3: vazio → IPA');
  assert.equal(fraseTrocaChope(3, 'Pilsen', 'IPA'), 'Tap 3: Pilsen → IPA');
  assert.equal(fraseRemocaoChope(2), 'Chope retirado da tap 2 (tap vazia)');
  assert.equal(fraseCardapioTurno({ cardapioNome: 'Sexta', produtos: 12, montadoNaHora: false }), 'Cardápio do turno definido: cardápio "Sexta" · 12 produto(s)');
  assert.equal(fraseCardapioTurno({ produtos: 3, montadoNaHora: true }), 'Cardápio do turno definido: montado na hora · 3 produto(s)');
  assert.equal(frasePrecoCardapio({ produto: 'IPA', volumeMl: 500, precoUnit: 18, escopo: 'TURNO' }), 'Preço de IPA 500 ml alterado para R$ 18,00 (só neste turno)');
  assert.match(frasePrecoCardapio({ produto: 'Água', precoUnit: 5.5, escopo: 'TEMPLATE' }), /^Preço de Água alterado para R\$ 5,50 \(no turno e no cardápio salvo\)$/);
  assert.equal(fraseClienteComanda(4, true), 'Cliente vinculado à comanda nº 4');
  assert.equal(fraseClienteComanda(4, false), 'Cliente desvinculado da comanda nº 4');
  assert.equal(fraseAvisoCliente({ pedidoNumero: 12, comandaNumero: 4 }), 'Cliente avisado pelo WhatsApp: pedido nº 12 da comanda nº 4 pronto');
  assert.match(fraseAvisoCliente({ pedidoNumero: 12, comandaNumero: 4, repetido: true }), /já estava registrado/);
  assert.equal(fraseSolicitacaoPagamentoAtendida(9), 'Pedido de conta da comanda nº 9 atendido no balcão (saiu da fila de solicitações)');
  assert.equal(fraseEstoqueMinimo('Água', 6), 'Estoque mínimo de Água definido em 6');
  assert.equal(fraseEstoqueMinimo('Água', null), 'Estoque mínimo de Água em branco (sem alerta de estoque baixo)');
  assert.equal(fraseQuantidadeItem({ nome: 'Água', de: 1, para: 3, comandaNumero: 4 }), 'Quantidade de Água aumentada de 1 para 3 na comanda nº 4');
  assert.equal(fraseQuantidadeItem({ nome: 'Água', de: 3, para: 1, comandaNumero: 4 }), 'Quantidade de Água reduzida de 3 para 1 na comanda nº 4');
  assert.equal(
    fraseConfiguracaoOperacional({ kitchenEnabled: true, barEnabled: false, quantidadeMesas: 20, operationMode: 'EVENTO', confirmacaoEstoque: true }),
    'Configuração da operação alterada: ligou cozinha · desligou bar · 20 mesa(s) · modo evento',
  );
  // Nenhuma frase genérica: nada de "comando(s) SQL".
  for (const f of [fraseTrocaChope(1, null, 'X'), fraseConfiguracaoOperacional({})]) assert.doesNotMatch(f, /comando\(s\) SQL/);
});

test('portão: toda escrita do catálogo declara a fonte da frase (describe ou fato)', () => {
  const semFonte = catalogEntries()
    .filter(([key, spec]) => !key.startsWith('GET ') && !spec.describe && spec.frase !== 'fato')
    .map(([key]) => key);
  assert.deepEqual(semFonte, []);
});

test('tela: rotas que eram "unresolved" agora têm tela de negócio', () => {
  const casos: Array<[string, string, string]> = [
    ['GET', '/api/produtos', 'Cardápio'],
    ['PUT', '/api/operacao/cardapios/:id', 'Cardápio'],
    ['POST', '/api/operacao/vendas', 'Venda avulsa'],
    ['GET', '/api/public/cervejarias/:slug/pontos-venda/:pontoVendaId/cardapio', 'Portal PDV'],
    ['POST', '/api/public/cervejarias/:slug/trailers/:trailerId/sessao', 'Portal do evento'],
    ['GET', '/api/public/cliente/comanda', 'Portal do evento'],
    ['GET', '/api/ranking/pdv/:pontoVendaId', 'Ranking'],
    ['GET', '/api/operacao/dashboard', 'Quadro do turno'],
    ['GET', '/api/cervejaria/dashboard', 'Quadro'],
    ['PATCH', '/api/cervejaria/branding', 'Aparência'],
    ['POST', '/api/usuarios', 'Equipe'],
    ['GET', '/api/trailers/operacional', 'Selecionar trailer'],
    ['GET', '/api/auth/me', 'Início'],
    ['POST', '/api/auth/logout', 'Sair'],
    ['POST', '/api/pedidos/:id/confirmar', 'Pedidos do portal'],
  ];
  for (const [m, r, tela] of casos) assert.equal(screenForHttp(m, r), tela, `${m} ${r}`);
  // Regras antigas continuam valendo.
  assert.equal(screenForHttp('GET', '/api/operacao/comandas'), 'Comandas');
  assert.equal(screenForHttp('POST', '/api/operacao/comandas'), 'Nova comanda');
});

test('polling: 1 documento por pessoa + rota a cada janela, conta as repetições omitidas; falha sempre registra', () => {
  let agora = 0;
  const gate = createPollingGate(10_000, () => agora);
  const k = pollingKey({ empresa: 'e1', actorType: 'usuario', actorId: 'u1', method: 'GET', route: '/api/operacao/cozinha' });
  assert.deepEqual(gate.decide(k, false), { emit: true, omitidas: 0 });
  agora = 3_000; assert.equal(gate.decide(k, false).emit, false);
  agora = 6_000; assert.equal(gate.decide(k, false).emit, false);
  agora = 7_000; assert.deepEqual(gate.decide(k, true), { emit: true, omitidas: 2 }); // falha: registra e não reinicia
  agora = 10_500; assert.deepEqual(gate.decide(k, false), { emit: true, omitidas: 2 });
  const outro = pollingKey({ empresa: 'e1', actorType: 'usuario', actorId: 'u2', method: 'GET', route: '/api/operacao/cozinha' });
  assert.equal(gate.decide(outro, false).emit, true);
  assert.equal(isPollingGet('/api/ranking/pdv/x', 'GET'), true);
  assert.equal(isPollingGet('/api/operacao/cozinha/x/status', 'PATCH'), false);
  assert.match(frasePolling('Consultou a fila da cozinha', 4), /atualização automática da tela .*4 repetição\(ões\) omitida\(s\)/);
});

test('hooks: GET de polling vira documento throttled com campos próprios; sem audit HTTP técnico', async () => {
  const docs: FunctionalDocument[] = [];
  const audits: unknown[] = [];
  let agora = 0;
  const gate = createPollingGate(60_000, () => agora);
  const app = Fastify();
  await app.register(cookie);
  registerCorrelationContext(app);
  registerAuditHooks(app, (a) => audits.push(a), (doc) => docs.push(doc), fakeLookup(), gate);
  app.get('/api/operacao/cozinha', async () => []);
  app.get('/api/health', async () => ({ ok: true }));
  try {
    for (let i = 0; i < 5; i += 1) { agora = i * 1000; await app.inject({ method: 'GET', url: '/api/operacao/cozinha' }); }
    agora = 61_000;
    await app.inject({ method: 'GET', url: '/api/operacao/cozinha' });
    await app.inject({ method: 'GET', url: '/api/health' });
    for (let i = 0; i < 100 && docs.length < 2; i += 1) await new Promise((r) => setTimeout(r, 20));
    await new Promise((r) => setTimeout(r, 50));
    assert.equal(docs.length, 2, 'primeira consulta + primeira depois da janela; health fora');
    assert.equal(docs[0].attributes['app.action.name'], 'cozinha.consultar_fila');
    assert.equal(docs[0].attributes['app.consulta.automatica'], true);
    assert.equal(docs[1].attributes['app.consulta.omitidas'], 4);
    assert.match(String(docs[1].attributes['app.summary']), /atualização automática da tela/);
    assert.equal(docs[1].attributes['ui.screen'], 'Cozinha');
    assert.equal(audits.length, 0);
  } finally {
    await app.close();
  }
});

test('SQL acima de 300: além do limite, os comandos continuam contados por texto (statements, max_repeats, falhas)', () => {
  const scope = createActionScope('a-overflow');
  const sel = 'SELECT "id" FROM "public"."Item" WHERE "id" = $1';
  const upd = 'UPDATE "public"."Saldo" SET "q" = $1 WHERE "id" = $2';
  for (let i = 0; i < MAX_EXECUTIONS_PER_ACTION; i += 1) recordExecution(scope, exec(sel, [`i${i}`]));
  for (let i = 0; i < 50; i += 1) recordExecution(scope, exec(upd, [i, 'x'], { outcome: i === 0 ? 'failure' : 'success', durationMs: 2 }));
  for (let i = 0; i < 10; i += 1) recordExecution(scope, exec(sel, ['extra']));
  assert.equal(scope.executions.length, MAX_EXECUTIONS_PER_ACTION);
  assert.equal(scope.droppedExecutions, 60);
  const db = buildDatabaseSection(scope.executions, { total: scope.totalExecutions, dropped: scope.droppedExecutions, overflow: scope.overflow }, 'driver');
  const statements = db.statements as Array<{ text: string; count: number; operation: string }>;
  assert.equal(db.query_count, 360);
  assert.equal(statements.find((s) => s.operation === 'UPDATE')?.count, 50, 'comando que só apareceu depois do limite não some');
  assert.equal(statements.find((s) => s.operation === 'SELECT')?.count, 310);
  assert.equal(db.max_repeats, 310);
  assert.equal(db.failed_count, 1);
  assert.equal(db.dropped_executions, 60);
  assert.equal(db.overflow_duration_ms, 100 + 15);
  assert.equal((db.executions as unknown[]).length, MAX_EXECUTIONS_PER_ACTION);
  // Texto distinto além do mapa de overflow: só contado.
  const muitos = createActionScope('a-overflow-2');
  for (let i = 0; i < MAX_EXECUTIONS_PER_ACTION; i += 1) recordExecution(muitos, exec(sel, [i]));
  for (let i = 0; i < MAX_OVERFLOW_STATEMENTS + 5; i += 1) recordExecution(muitos, exec(`SELECT ${i}`, []));
  assert.equal(muitos.overflow?.size, MAX_OVERFLOW_STATEMENTS);
  assert.equal(muitos.overflowUntracked, 5);
});

test('portal: abertura da comanda diz o número e se o cliente voltou a ela', () => {
  assert.equal(formatTransacaoDescricao('COMANDA_CRIADA', { origem: 'PORTAL_PDV', numero: 7, reused: false }), 'Cliente abriu a comanda nº 7 pelo portal');
  assert.equal(formatTransacaoDescricao('COMANDA_CRIADA', { origem: 'PORTAL_PDV', numero: 7, reused: true }), 'Cliente voltou à comanda nº 7 pelo portal');
  assert.equal(formatTransacaoDescricao('COMANDA_CRIADA', { clienteNome: 'Mesa 3' }), 'Comanda aberta — Mesa 3');
});

test('TAP-209 rodada 4: frases de comanda aberta, estoque, torneira e valores em reais', () => {
  assert.equal(formatTransacaoDescricao('COMANDA_CRIADA', { identificador: 'Mesa do canto', tipo: 'APELIDO', numero: 7 }), 'Comanda nº 7 aberta — Mesa do canto');
  assert.equal(formatTransacaoDescricao('COMANDA_CRIADA', { identificador: '5', tipo: 'MESA', numero: 8 }), 'Comanda nº 8 aberta — mesa 5');
  assert.equal(formatTransacaoDescricao('COMANDA_CRIADA', {}), 'Comanda aberta — avulsa');
  assert.equal(formatTransacaoDescricao('CASH_REGISTER_OPENED', { trocoInicial: 100 }), 'Caixa aberto — troco R$ 100,00');
  const saldos = [{ produtoId: 'p1', nome: 'Água', quantidade: 62 }, { produtoId: 'p2', nome: 'Coco', quantidade: 3 }];
  assert.equal(formatSemanticFact('INVENTORY_MOVEMENT', { operacao: 'entrada', produtoId: 'p1', quantidade: 50, produtoNome: 'Água', payload: { saldos } }), 'Entrada de 50 no estoque de Água (saldo: 62)');
  assert.equal(formatSemanticFact('INVENTORY_MOVEMENT', { operacao: 'saida', tipo: 'CONSUMO_INTERNO', produtoId: 'p2', quantidade: 1, produtoNome: 'Coco', payload: { saldos } }), 'Saída de 1 do estoque de Coco (consumo interno; saldo: 3)');
  assert.equal(formatSemanticFact('INVENTORY_MOVEMENT', { operacao: 'ajuste', produtoId: 'p1', quantidadeNova: 40, produtoNome: 'Água' }), 'Estoque de Água ajustado para 40');
  const tap = actionSpecFor('POST', '/api/taps')!;
  assert.equal(tap.describe!({ input: { numero: 1 }, output: { numero: 1, produto: { nome: 'Pilsen' } } }), 'Torneira 1 cadastrada com Pilsen');
  assert.equal(tap.describe!({ input: { numero: 2 } }), 'Torneira 2 cadastrada');
});

// ---- Revisão de produção (TAP-209): itens 1 a 8 ----

test('caixa: fechamento sem contagem, sem diferença e com diferença — campos numéricos e frase com milhar', () => {
  const zerado = { gaveta: { esperadoDinheiro: 400 }, esperado: { dinheiro: 380, pix: 600, cartaoDebito: 250, cartaoCredito: 150 }, contado: { dinheiro: 0, pix: 0, cartaoDebito: 0, cartaoCredito: 0 }, diferencas: { dinheiro: -400, pix: -600, cartaoDebito: -250, cartaoCredito: -150 } };
  const scope = createActionScope('caixa-fechar');
  const semContagem = registrarFechamentoCaixa(zerado, 140_000, scope);
  assert.deepEqual(semContagem, { esperadoCentavos: 140_000, contadoCentavos: 0, divergenciaCentavos: 140_000, semContagem: true });
  assert.equal(scope.labels['app.caixa.divergencia'], 1400);
  assert.equal(scope.labels['app.caixa.esperado'], 1400);
  assert.equal(scope.labels['app.caixa.contado'], 0);
  assert.equal(scope.labels['app.caixa.sem_contagem'], true);
  assert.equal(fraseFechamentoCaixa(semContagem), 'Caixa fechado sem contagem — esperado R$ 1.400,00');

  const certo = resumoFechamentoCaixa({ ...zerado, contado: { dinheiro: 400, pix: 600, cartaoDebito: 250, cartaoCredito: 150 }, diferencas: { dinheiro: 0, pix: 0, cartaoDebito: 0, cartaoCredito: 0 } });
  assert.equal(certo.semContagem, false);
  assert.equal(fraseFechamentoCaixa(certo), 'Caixa fechado sem diferença');

  const faltou = resumoFechamentoCaixa({ gaveta: { esperadoDinheiro: 480 }, esperado: { pix: 600, cartaoDebito: 250, cartaoCredito: 150 }, contado: { dinheiro: 400, pix: 600, cartaoDebito: 250, cartaoCredito: 150 }, diferencas: { dinheiro: -80, pix: 0, cartaoDebito: 0, cartaoCredito: 0 } });
  assert.equal(fraseFechamentoCaixa(faltou), 'Caixa fechado com diferença de R$ 80,00 (esperado R$ 1.480,00, contado R$ 1.400,00)');

  // Caixa sem movimento (nada esperado, nada contado) não é "sem contagem".
  assert.equal(resumoFechamentoCaixa({ gaveta: { esperadoDinheiro: 0 }, esperado: { pix: 0, cartaoDebito: 0, cartaoCredito: 0 }, contado: { dinheiro: 0, pix: 0, cartaoDebito: 0, cartaoCredito: 0 }, diferencas: { dinheiro: 0, pix: 0, cartaoDebito: 0, cartaoCredito: 0 } }).semContagem, false);

  // A frase do documento vem da transação: mesmo texto, e registros antigos continuam legíveis.
  assert.equal(formatTransacaoDescricao('CASH_REGISTER_CLOSED', { divergenciaCentavos: 140_000, esperadoCentavos: 140_000, contadoCentavos: 0, semContagem: true }), 'Caixa fechado sem contagem — esperado R$ 1.400,00');
  assert.equal(formatSemanticFact('CASH_REGISTER_CLOSED', { divergenciaCentavos: 8_000, esperadoCentavos: 148_000, contadoCentavos: 140_000, semContagem: false }), 'Caixa fechado com diferença de R$ 80,00 (esperado R$ 1.480,00, contado R$ 1.400,00)');
  assert.equal(formatTransacaoDescricao('CASH_REGISTER_CLOSED', { divergenciaCentavos: 236_700 }), 'Caixa fechado — divergência R$ 2.367,00');

  // Valores em reais sempre com separador de milhar, inclusive o troco da abertura.
  assert.equal(reais(2367), 'R$ 2.367,00');
  assert.equal(reais(1234567.891), 'R$ 1.234.567,89');
  assert.equal(formatTransacaoDescricao('CASH_REGISTER_OPENED', { trocoInicial: 2367 }), 'Caixa aberto — troco R$ 2.367,00');
  assert.equal(actionSpecFor('POST', '/api/operacao/caixa/abrir')!.describe!({ input: { trocoInicial: 1500 } }), 'Caixa aberto com troco inicial de R$ 1.500,00');

  const campos = new Set(FIELD_DICTIONARY.map((f) => f.field));
  for (const campo of ['app.caixa.esperado', 'app.caixa.contado', 'app.caixa.sem_contagem']) assert.ok(campos.has(`attributes.${campo}`), campo);
});

test('id da ação: gerado no servidor, um por requisição, mesmo com o x-correlation-id repetido', async () => {
  const docs: FunctionalDocument[] = [];
  const app = Fastify();
  await app.register(cookie);
  registerCorrelationContext(app);
  registerAuditHooks(app, () => undefined, (doc) => docs.push(doc), fakeLookup());
  app.post('/api/operacao/caixa/movimentos', async () => ({ ok: true }));
  try {
    const correlationId = '123e4567-e89b-42d3-a456-426614174055';
    for (let i = 0; i < 2; i += 1) {
      await app.inject({ method: 'POST', url: '/api/operacao/caixa/movimentos', headers: { 'x-correlation-id': correlationId }, payload: { valor: 10 } });
    }
    for (let i = 0; i < 100 && docs.length < 2; i += 1) await new Promise((r) => setTimeout(r, 20));
    assert.equal(docs.length, 2);
    const [a, b] = docs;
    assert.notEqual(a.attributes['app.action.id'], b.attributes['app.action.id']);
    assert.match(String(a.attributes['app.action.id']), /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    assert.equal(a.attributes.correlationId, correlationId);
    assert.equal(b.attributes.correlationId, correlationId);
    assert.equal(((a.body.app as Record<string, unknown>).correlation_id), correlationId);
  } finally {
    await app.close();
  }
});

test('recusa 401 antes do handler: nome de negócio do catálogo e motivo em português (FST_JWT_*)', async () => {
  const docs: FunctionalDocument[] = [];
  const app = Fastify();
  await app.register(cookie);
  await app.register(jwt, { secret: 'segredo-de-teste-com-tamanho-suficiente', cookie: { cookieName: 'token', signed: false } });
  registerCorrelationContext(app);
  registerAuditHooks(app, () => undefined, (doc) => docs.push(doc), fakeLookup());
  // Mesmo contrato do handler global (app.ts): a recusa do @fastify/jwt sai como { error: mensagem }.
  app.setErrorHandler((error, _request, reply) => reply.status((error as { statusCode?: number }).statusCode ?? 500).send({ error: (error as Error).message }));
  app.get('/api/operacao/comandas', { preHandler: [async (request) => { await request.jwtVerify(); }] }, async () => {
    setActionName('comanda.filtrar');
    return [];
  });
  try {
    const res = await app.inject({ method: 'GET', url: '/api/operacao/comandas' });
    assert.equal(res.statusCode, 401);
    for (let i = 0; i < 100 && docs.length < 1; i += 1) await new Promise((r) => setTimeout(r, 20));
    const [doc] = docs;
    assert.equal(doc.attributes['app.action.name'], 'comanda.filtrar');
    assert.equal(doc.attributes['app.summary'], 'Recusado: Listou comandas · sessão ausente ou expirada — faça login de novo');
    assert.doesNotMatch(String(doc.attributes['app.summary']), /No Authorization|request\.cookies/);
  } finally {
    await app.close();
  }

  // Todos os códigos conhecidos do @fastify/jwt têm tradução, pelo código ou pela mensagem padrão.
  const codigos = ['FST_JWT_NO_AUTHORIZATION_IN_COOKIE', 'FST_JWT_NO_AUTHORIZATION_IN_HEADER', 'FST_JWT_AUTHORIZATION_TOKEN_EXPIRED', 'FST_JWT_AUTHORIZATION_TOKEN_INVALID',
    'FST_JWT_AUTHORIZATION_TOKEN_UNTRUSTED', 'FAST_JWT_MISSING_SIGNATURE', 'FST_JWT_BAD_REQUEST', 'FST_JWT_BAD_COOKIE_REQUEST'];
  assert.deepEqual(Object.keys(ERRO_JWT_TRADUZIDO).sort(), [...codigos].sort());
  for (const codigo of codigos) assert.match(motivoDoErro('qualquer coisa', codigo), /[áãçéêíóôõú]|sessão|login/i, codigo);
  const mensagens = ['No Authorization was found in request.cookies', 'No Authorization was found in request.headers', 'Authorization token expired',
    'Authorization token is invalid: The token signature is invalid.', 'Untrusted authorization token', 'Unsigned authorization token',
    'Format is Authorization: Bearer [token]', 'Cookie could not be parsed in request'];
  for (const m of mensagens) assert.doesNotMatch(motivoDoErro(m), /Authorization|token|Cookie/, m);
  assert.equal(motivoDoErro('Authorization token expired'), 'sessão expirada — faça login de novo');
  assert.equal(motivoDoErro('Comanda não encontrada'), 'Comanda não encontrada');
});

test('portão: toda rota registrada no app tem nome de negócio no catálogo e tradução (vale para recusa antes do handler)', async () => {
  const { buildApp } = await import('../../app.js');
  const rotas: Array<{ method: string; url: string }> = [];
  const app = await buildApp({
    onRoute: ({ method, url }) => {
      for (const m of Array.isArray(method) ? method : [method]) if (m !== 'HEAD' && m !== 'OPTIONS') rotas.push({ method: m, url });
    },
  });
  try {
    await app.ready();
  } finally {
    await app.close();
  }
  const naTrilha = rotas.filter((r) => r.url.startsWith('/api/') && !shouldSkipFunctional(r.url.replace(/:[A-Za-z]+/g, 'x'), r.method));
  assert.ok(naTrilha.length > 100, `rotas na trilha: ${naTrilha.length}`);
  const semNome = naTrilha.filter((r) => !actionSpecFor(r.method, r.url)).map((r) => `${r.method} ${r.url}`);
  assert.deepEqual(semNome, [], 'rota sem entrada no catálogo sai com nome cru (ex.: comandas.consultar) quando é recusada antes do handler');
  const semTraducao = naTrilha.map((r) => actionSpecFor(r.method, r.url)!.name).filter((n) => !ACTION_LABELS[n]);
  assert.deepEqual([...new Set(semTraducao)], []);
  assert.equal(actionSpecFor('GET', '/api/operacao/comandas')?.name, 'comanda.filtrar');
  assert.equal(actionSpecFor('GET', '/api/operacao/comandas/:id')?.name, 'comanda.consultar');
});

function tokenAssinado(payload: Record<string, unknown>, segredo: string | null): string {
  const b64 = (v: unknown) => Buffer.from(JSON.stringify(v)).toString('base64url');
  const cabecalho = b64({ alg: segredo ? 'HS256' : 'none', typ: 'JWT' });
  const corpo = b64(payload);
  const assinatura = segredo ? createHmac('sha256', segredo).update(`${cabecalho}.${corpo}`).digest('base64url') : '';
  return `${cabecalho}.${corpo}.${assinatura}`;
}

test('logout: autor identificado pela assinatura mesmo com a sessão vencida; sem credencial válida, "Saiu (sessão já expirada)"', async () => {
  const segredo = 'segredo-de-teste-com-tamanho-suficiente';
  const docs: FunctionalDocument[] = [];
  const app = Fastify();
  await app.register(cookie);
  await app.register(jwt, { secret: segredo, cookie: { cookieName: 'token', signed: false } });
  app.decorate('authenticate', async () => undefined);
  registerCorrelationContext(app);
  registerAuditHooks(app, () => undefined, (doc) => docs.push(doc), fakeLookup());
  const { authRoutes } = await import('../../routes/auth.js');
  await app.register(authRoutes, { prefix: '/api/auth' });
  const agora = Math.floor(Date.now() / 1000);
  const usuario = { sub: 'u-logout', nome: 'Pessoa Teste', email: 'pessoa@example.test', papel: 'ATENDENTE', cervejariaId: null, pwdAt: 1 };
  const casos: Array<[string, string | undefined]> = [
    ['ativa', tokenAssinado({ ...usuario, iat: agora, exp: agora + 3600 }, segredo)],
    ['expirada', tokenAssinado({ ...usuario, iat: agora - 7200, exp: agora - 3600 }, segredo)],
    ['outro segredo', tokenAssinado({ ...usuario, iat: agora - 7200, exp: agora - 3600 }, 'outro-segredo-qualquer-de-teste')],
    ['sem assinatura', tokenAssinado({ ...usuario, iat: agora - 7200, exp: agora + 3600 }, null)],
    ['sem cookie', undefined],
  ];
  try {
    for (const [n, [, token]] of casos.entries()) {
      const res = await app.inject({ method: 'POST', url: '/api/auth/logout', ...(token ? { cookies: { token } } : {}) });
      assert.equal(res.statusCode, 200);
      // Um documento por vez, na ordem dos casos.
      for (let i = 0; i < 100 && docs.length < n + 1; i += 1) await new Promise((r) => setTimeout(r, 20));
    }
    assert.equal(docs.length, casos.length);
    const [ativa, expirada, outroSegredo, semAssinatura, semCookie] = docs;
    assert.equal(ativa.attributes['user.id'], 'u-logout');
    assert.equal(ativa.attributes['app.logout.sessao'], 'ativa');
    assert.equal(ativa.attributes['app.summary'], 'Saiu do sistema (sessão encerrada neste aparelho)');
    assert.equal(expirada.attributes['actor.type'], 'usuario');
    assert.equal(expirada.attributes['user.id'], 'u-logout');
    assert.equal(expirada.attributes['app.logout.sessao'], 'expirada');
    assert.equal(expirada.attributes['app.action.name'], 'sessao.logout');
    for (const doc of [outroSegredo, semAssinatura, semCookie]) {
      assert.equal(doc.attributes['actor.type'], 'anonymous');
      assert.equal(doc.attributes['user.id'], undefined);
      assert.equal(doc.attributes['app.logout.sessao'], 'ausente');
      assert.equal(doc.attributes['app.summary'], 'Saiu (sessão já expirada)');
    }
  } finally {
    await app.close();
  }
});

test('preferências da tela de comandas: frase diz o valor novo e o anterior', () => {
  assert.equal(
    fraseOperacaoComandas({ comandasAlarmeAtivo: true, comandasAlarmeIntervaloSegundos: 30 }, { comandasAlarmeAtivo: false, comandasAlarmeIntervaloSegundos: 15, exibirKpisComanda: true }),
    'Preferências da tela de comandas alteradas: alarme de comandas ligado (antes desligado) · intervalo do alarme 30 s (antes 15 s)',
  );
  assert.equal(fraseOperacaoComandas({ comandasColunaUnica: true }, { comandasColunaUnica: true }), 'Preferências da tela de comandas alteradas: comandas em coluna única ligado (sem mudança)');
  assert.equal(fraseOperacaoComandas({ exibirKpisComanda: false }), 'Preferências da tela de comandas alteradas: indicadores na comanda desligado');
  assert.equal(fraseOperacaoComandas({ usaCardapio: true }), 'Preferências da tela de comandas salvas sem mudanças');
  const spec = actionSpecFor('PATCH', '/api/cervejaria/operacao')!;
  assert.equal(spec.name, 'configuracao.alterar_modo_operacao');
  assert.equal(spec.describe!({ input: { comandasAlarmeAtivo: false } }), 'Preferências da tela de comandas alteradas: alarme de comandas desligado');
  assert.doesNotMatch(ACTION_LABELS[spec.name]!, /modo de operação/i);
});

test('polling: documento sem texto de SQL (só contagens e tempo); escrita continua com o SQL completo', async (t) => {
  const captura = process.env.PRISMA_SQL_CAPTURE;
  process.env.PRISMA_SQL_CAPTURE = 'driver';
  t.after(() => { if (captura === undefined) delete process.env.PRISMA_SQL_CAPTURE; else process.env.PRISMA_SQL_CAPTURE = captura; });
  const docs: FunctionalDocument[] = [];
  const app = Fastify();
  await app.register(cookie);
  registerCorrelationContext(app);
  registerAuditHooks(app, () => undefined, (doc) => docs.push(doc), fakeLookup(), createPollingGate(60_000));
  const sql = 'SELECT "public"."Pedido"."id" FROM "public"."Pedido" WHERE "public"."Pedido"."status" = $1';
  app.get('/api/operacao/cozinha', async () => {
    recordExecution(currentActionScope(), exec(sql, ['RECEBIDO']));
    recordExecution(currentActionScope(), exec(sql, ['EM_PREPARO']));
    return [];
  });
  app.post('/api/operacao/estoque/entrada', async () => {
    recordExecution(currentActionScope(), exec('UPDATE "public"."Saldo" SET "q" = $1 WHERE "id" = $2', [5, 'p1']));
    return { ok: true };
  });
  try {
    await app.inject({ method: 'GET', url: '/api/operacao/cozinha' });
    await app.inject({ method: 'POST', url: '/api/operacao/estoque/entrada', payload: { produtoId: 'p1', quantidade: 5 } });
    for (let i = 0; i < 100 && docs.length < 2; i += 1) await new Promise((r) => setTimeout(r, 20));
    const polling = docs.find((d) => d.attributes['app.consulta.automatica'] === true)!;
    const escrita = docs.find((d) => d !== polling)!;
    assert.equal(polling.attributes['app.database.capture'], 'in_process');
    assert.equal(polling.attributes['app.sql.text'], undefined);
    assert.equal(polling.attributes['app.database.query_count'], 2);
    assert.equal(polling.attributes['app.database.max_repeats'], 2);
    assert.equal(typeof polling.attributes['app.action.duration_ms'], 'number');
    const db = (polling.body.app as Record<string, Record<string, unknown>>).database;
    assert.equal(db.detail, 'omitted_polling');
    assert.equal(db.statements, undefined);
    assert.equal(db.executions, undefined);
    assert.equal(db.duration_ms, 3);
    assert.deepEqual(db.tables, ['public.Pedido']);
    assert.doesNotMatch(JSON.stringify(polling), /RECEBIDO|EM_PREPARO|"public"\."Pedido"\."status"/);

    assert.match(String(escrita.attributes['app.sql.text']), /UPDATE "public"\."Saldo" SET "q" = 5/);
    assert.ok(Array.isArray((escrita.body.app as Record<string, Record<string, unknown>>).database.statements));
  } finally {
    await app.close();
  }
});
