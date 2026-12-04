/**
 * TAP-209 — validação da trilha funcional no DEV (API :3002 + Elastic local).
 *
 * Cria um usuário DONO sintético (senha aleatória, e-mail .invalid) numa empresa
 * do DEV com comanda aberta, executa ações reais pela API e confere no
 * Elasticsearch DEV que cada ação virou UM documento em logs-functional.otel-dev
 * com SQL, filtros e objetos. Apaga o usuário no fim. Recusa qualquer host fora de localhost.
 *
 * Uso: node --import ../scripts/node24-tsx-host.mjs --import tsx scripts/obs/functional-trail-dev-validate.ts
 */
import { randomBytes, randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';

const BASE = 'http://127.0.0.1:3002';
const root = join(import.meta.dirname, '..', '..', '..');

function readEnv(path: string): Record<string, string> {
  const env: Record<string, string> = {};
  if (!existsSync(path)) return env;
  for (const raw of readFileSync(path, 'utf8').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq < 1) continue;
    let v = line.slice(eq + 1).trim();
    if (v.length >= 2 && (v[0] === '"' || v[0] === '\'') && v.endsWith(v[0])) v = v.slice(1, -1);
    env[line.slice(0, eq).trim()] = v;
  }
  return env;
}

const isLocal = (url: string) => ['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname);
const backendEnv = readEnv(join(root, 'backend', '.env.development'));
const obsEnv = readEnv(join(root, 'deploy', 'observability', '.env.observability'));
const databaseUrl = backendEnv.DATABASE_URL;
const esUrl = (obsEnv.ELASTICSEARCH_URL || 'http://localhost:9200').replace(/\/$/, '');
if (!databaseUrl || !isLocal(databaseUrl) || !isLocal(esUrl)) throw new Error('DEV_ONLY: banco e Elastic precisam ser locais');

const esUser = obsEnv.ELASTIC_ADMIN_USER || obsEnv.ELASTIC_USER;
const esPass = obsEnv.ELASTIC_ADMIN_PASSWORD || obsEnv.ELASTIC_PASSWORD;
const esAuth = esUser && esPass ? `Basic ${Buffer.from(`${esUser}:${esPass}`).toString('base64')}` : obsEnv.ELASTIC_API_KEY ? `ApiKey ${obsEnv.ELASTIC_API_KEY}` : undefined;

async function es(path: string, body?: unknown): Promise<Record<string, unknown>> {
  const res = await fetch(esUrl + path, {
    method: body ? 'POST' : 'GET',
    headers: { 'content-type': 'application/json', ...(esAuth ? { authorization: esAuth } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return res.json() as Promise<Record<string, unknown>>;
}

const prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
let userId: string | undefined;

async function main() {
  // Mesma regra de whereComandaOperacao: comanda de caixa ligada ao ponto de venda da empresa.
  const comanda = await prisma.comanda.findFirst({
    where: { status: 'ABERTA', origem: 'CAIXA', pontoVendaId: { not: null } },
    orderBy: { createdAt: 'desc' },
    select: { id: true, pontoVenda: { select: { cervejariaId: true } } },
  });
  const cervejariaId = comanda?.pontoVenda?.cervejariaId;
  if (!cervejariaId) throw new Error('Nenhuma empresa com comanda aberta no DEV');

  const password = randomBytes(24).toString('base64url');
  const email = `qa-functional-${randomUUID().slice(0, 8)}@example.invalid`;
  const user = await prisma.usuario.create({
    data: { nome: 'QA Trilha Funcional', email, senhaHash: await bcrypt.hash(password, 10), papel: 'DONO', cervejariaId },
  });
  userId = user.id;

  const login = await fetch(`${BASE}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, senha: password }) });
  if (!login.ok) throw new Error(`login ${login.status}`);
  const cookie = login.headers.getSetCookie().map((c) => c.split(';', 1)[0]).join('; ');
  const call = async (method: string, path: string, body?: unknown) => {
    const id = randomUUID();
    const res = await fetch(BASE + path, {
      method,
      headers: { cookie, 'x-correlation-id': id, ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    await res.arrayBuffer();
    return { id, path, method, status: res.status };
  };

  const calls = [];
  calls.push({ ...(await call('GET', '/api/operacao/comandas?status=ABERTA')), scenario: 'comanda.filtrar' });
  if (comanda) calls.push({ ...(await call('GET', `/api/operacao/comandas/${comanda.id}`)), scenario: 'comanda.detalhe' });
  if (comanda) {
    calls.push({ ...(await call('POST', `/api/operacao/comandas/${comanda.id}/pedidos`, {
      itens: [{ produtoId: 'qa-produto-inexistente', quantidade: 1, observacao: 'teste trilha' }],
      idempotencyKey: randomUUID(),
    })), scenario: 'comanda.lancar_itens (produto inexistente)' });
  }
  // Concorrência: 12 filtros diferentes ao mesmo tempo; cada documento só pode ter o próprio status.
  const statuses = ['ABERTA', 'FECHADA', 'CANCELADA'] as const;
  const concurrent = await Promise.all(Array.from({ length: 12 }, (_, i) => {
    const status = statuses[i % 3];
    return call('GET', `/api/operacao/comandas?status=${status}`).then((r) => ({ ...r, scenario: `concorrente ${status}`, status_filter: status }));
  }));
  calls.push(...concurrent);

  // O SDK e o collector despacham em lote: consulta até todos chegarem (máx. 40 s).
  const ids = calls.map((c) => c.id);
  let hits: Record<string, unknown>[] = [];
  for (let attempt = 0; attempt < 20; attempt += 1) {
    await new Promise((r) => setTimeout(r, 2000));
    await es('/logs-functional.otel-dev/_refresh', {});
    const found = await es('/logs-functional.otel-dev/_search', { size: 100, query: { terms: { 'attributes.app.action.id': ids } } });
    hits = ((found.hits as { hits?: Array<{ _source: Record<string, unknown> }> })?.hits ?? []).map((h) => h._source);
    if (new Set(hits.map((h) => (h.attributes as Record<string, string>)['app.action.id'])).size >= ids.length) break;
  }
  const byId = new Map<string, Record<string, unknown>[]>();
  for (const h of hits) {
    const id = (h.attributes as Record<string, string>)['app.action.id'];
    byId.set(id, [...(byId.get(id) ?? []), h]);
  }

  const report = calls.map((c) => {
    const docs = byId.get(c.id) ?? [];
    const doc = docs[0];
    const app = ((doc?.body as { structured?: { app?: Record<string, Record<string, unknown>> } })?.structured?.app) ?? {};
    const db = app.database ?? {};
    const executions = (db.executions as Array<{ params?: Array<{ value?: unknown }> }> | undefined) ?? [];
    const filterStatus = (app.filters?.effective as { data?: { status?: string } } | undefined)?.data?.status;
    const ownStatusOnly = 'status_filter' in c
      ? executions.every((e) => !(e.params ?? []).some((p) => statuses.includes(p.value as never) && p.value !== c.status_filter))
      : undefined;
    return {
      scenario: c.scenario,
      http: c.status,
      documents: docs.length,
      name: (app.action as Record<string, unknown> | undefined)?.name,
      result: (app.action as Record<string, unknown> | undefined)?.result,
      screen: (app.screen as Record<string, unknown> | undefined)?.name ?? (app.screen as Record<string, unknown> | undefined)?.source,
      capture: db.capture,
      query_count: db.query_count,
      distinct: db.distinct_statements,
      max_repeats: db.max_repeats,
      transactions: db.transactions,
      tables: db.tables,
      filters_status: filterStatus,
      input_redacted: (app.objects?.input as { redacted_paths?: string[] } | undefined)?.redacted_paths,
      output: app.objects?.output ? { type: (app.objects.output as { type: string }).type, bytes: (app.objects.output as { bytes: number }).bytes } : undefined,
      ...(ownStatusOnly !== undefined ? { own_status_only: ownStatusOnly } : {}),
    };
  });
  const concurrency = report.filter((r) => r.scenario.startsWith('concorrente'));
  console.log(JSON.stringify({
    tenant: 'DEV (empresa com mais comandas abertas)',
    calls: calls.length,
    documents: hits.length,
    one_document_per_action: report.every((r) => r.documents === 1),
    concurrency_isolated: concurrency.every((r) => r.own_status_only === true && r.filters_status === r.scenario.split(' ')[1]),
    report,
  }, null, 2));
}

try {
  await main();
} finally {
  if (userId) {
    try {
      await prisma.usuario.delete({ where: { id: userId } });
      console.log('cleanup: usuário sintético apagado');
    } catch (error) {
      console.log(`cleanup: falhou (${(error as { code?: string }).code ?? 'erro'}); usuário ${userId} ficou no DEV`);
    }
  }
  await prisma.$disconnect();
}
