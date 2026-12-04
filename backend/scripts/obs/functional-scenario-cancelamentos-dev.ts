/**
 * TAP-209 — cenário de cancelamentos da trilha funcional no DEV (API :3002).
 *
 * Abre caixa e três comandas e passa por todos os cancelamentos do PDV:
 *  A (cliente fictício): Água ×2, Porção ×1, Drink ×2
 *    1. cancela 1 Água (imediato, parcial)
 *    2. cancela a Porção (pendente) → tentativa repetida recusada → cozinha confirma
 *    3. bar entrega os Drinks → cancela 1 Drink entregue com motivo e estoque devolvido
 *  B: Porção → dono pede cancelamento do pedido inteiro → cozinha confirma → cancela a comanda vazia
 *  C: Drink → cancela a comanda inteira com pedido na fila → bar confirma o cancelamento do pedido
 *  Por fim paga a comanda A e fecha o caixa.
 *
 * Só DEV: recusa banco fora de localhost. Usuário DONO sintético (qa-cenario-*@example.invalid,
 * senha aleatória nunca exibida), produtos "QA Trilha" e cliente fictício ficam no DEV.
 *
 * Uso: node --import ../scripts/node24-tsx-host.mjs --import tsx scripts/obs/functional-scenario-cancelamentos-dev.ts <pontoVendaId>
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

const databaseUrl = readEnv(join(root, 'backend', '.env.development')).DATABASE_URL;
if (!databaseUrl || !['localhost', '127.0.0.1', '[::1]'].includes(new URL(databaseUrl).hostname)) throw new Error('DEV_ONLY');
const prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });

type Step = { step: string; method: string; path: string; status: number; correlationId: string; note?: string };
const steps: Step[] = [];
let cookie = '';

async function call<T = Record<string, unknown>>(step: string, method: string, path: string, body?: unknown, okStatuses = [200, 201]): Promise<T> {
  const correlationId = randomUUID();
  const res = await fetch(BASE + path, {
    method,
    headers: { cookie, 'x-correlation-id': correlationId, ...(body !== undefined ? { 'content-type': 'application/json' } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data: unknown = text;
  try { data = JSON.parse(text); } catch { /* texto */ }
  const entry: Step = { step, method, path: path.split('?')[0], status: res.status, correlationId };
  steps.push(entry);
  if (!okStatuses.includes(res.status)) {
    entry.note = typeof data === 'object' && data && 'error' in data ? String((data as { error: unknown }).error) : text.slice(0, 200);
    throw Object.assign(new Error(`${step}: HTTP ${res.status} ${entry.note}`), { data });
  }
  if (typeof data === 'object' && data && 'error' in data) entry.note = String((data as { error: unknown }).error);
  return data as T;
}

type Item = { id: string; produtoId: string; quantidade: number };
type Pedido = { id: string; numero: number; status: string; itens: Item[] };
type Detalhe = { id: string; total: number; pedidos: Pedido[] };

const reais = (n: number) => Math.round(n * 100) / 100;

async function main(pontoVendaArg?: string) {
  if (!pontoVendaArg) throw new Error('Informe o pontoVendaId (empresa com cozinha ligada e caixa fechado).');
  const pontoVenda = await prisma.pontoVenda.findFirstOrThrow({ where: { id: pontoVendaArg, ativo: true }, select: { id: true, cervejariaId: true } });
  if (await prisma.sessaoCaixaOperacao.count({ where: { pontoVendaId: pontoVenda.id, status: 'ABERTO' } })) {
    throw new Error('Já existe caixa aberto neste ponto de venda; escolha outro.');
  }

  const password = randomBytes(24).toString('base64url');
  const email = `qa-cenario-${randomUUID().slice(0, 8)}@example.invalid`;
  await prisma.usuario.create({ data: { nome: 'QA Cenário Cancelamentos', email, senhaHash: await bcrypt.hash(password, 10), papel: 'DONO', cervejariaId: pontoVenda.cervejariaId } });
  const login = await fetch(`${BASE}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, senha: password }) });
  if (!login.ok) throw new Error(`login ${login.status}`);
  cookie = login.headers.getSetCookie().map((c) => c.split(';', 1)[0]).join('; ');
  const pv = pontoVenda.id;

  const config = await call<{ enablements?: { bar?: boolean } }>('configuracao.consultar', 'GET', '/api/cervejaria/configuracao-operacional');
  const barJaLigado = config.enablements?.bar === true;
  if (!barJaLigado) await call('configuracao.ligar_bar', 'PATCH', '/api/cervejaria/configuracao-operacional', { barEnabled: true });

  try {
    const sufixo = randomUUID().slice(0, 4);
    const cats = await call<{ categoriasPdv?: Array<{ id: string }> }>('produto.categorias', 'GET', '/api/operacao/produtos/categorias');
    const categoriaPdvId = cats.categoriasPdv?.[0]?.id
      ?? (await call<{ id: string }>('produto.criar_categoria', 'POST', '/api/operacao/produtos/categorias', { nome: 'QA Trilha' })).id;
    const criar = (nome: string, extra: Record<string, unknown>) => call<{ id: string }>(`produto.criar (${nome})`, 'POST', '/api/operacao/produtos', {
      nome: `QA Trilha ${nome} ${sufixo}`, categoriaPdvId, controlaEstoque: true, ...extra,
    });
    const porcao = await criar('Porção', { tipo: 'COMIDA', precoUnit: 42.9, exigePreparo: true, estacaoPreparo: 'COZINHA' });
    const drink = await criar('Drink', { tipo: 'BEBIDA', formato: 'OUTRO', precoUnit: 28.5, exigePreparo: true, estacaoPreparo: 'BAR' });
    const agua = await criar('Água', { tipo: 'BEBIDA', formato: 'GARRAFA', precoUnit: 6, exigePreparo: false });
    for (const p of [porcao, drink, agua]) {
      await call('estoque.entrada', 'POST', '/api/operacao/estoque/entrada', { pontoVendaId: pv, produtoId: p.id, quantidade: 20, observacao: 'Reposição cenário QA' });
    }

    const trocoInicial = 100;
    await call('caixa.abrir', 'POST', '/api/operacao/caixa/abrir', { pontoVendaId: pv, trocoInicial, produtoIds: [porcao.id, drink.id, agua.id], confirmarDataDiferente: true });

    const abrir = (nome: string, extra: Record<string, unknown> = {}) => call<{ id: string }>(`comanda.abrir (${nome})`, 'POST', '/api/operacao/comandas', {
      pontoVendaId: pv, tipo: 'APELIDO', identificador: `QA Cancel ${nome} ${sufixo}`, ...extra,
    });
    const lancar = (nome: string, comandaId: string, itens: Array<{ produtoId: string; quantidade: number }>) => call(
      `comanda.lancar_itens (${nome})`, 'POST', `/api/operacao/comandas/${comandaId}/pedidos`, { idempotencyKey: randomUUID(), itens },
    );
    const detalhe = (comandaId: string) => call<Detalhe>('comanda.consultar', 'GET', `/api/operacao/comandas/${comandaId}`);
    const achar = (d: Detalhe, produtoId: string) => {
      for (const pedido of d.pedidos) for (const item of pedido.itens) if (item.produtoId === produtoId) return { pedido, item };
      throw new Error(`item ${produtoId} não encontrado na comanda`);
    };

    // ---- Comanda A: cancelamentos de item ----
    const clienteTelefone = `2790000${String(randomBytes(2).readUInt16BE(0) % 10000).padStart(4, '0')}`;
    const a = await abrir('A', { clienteNome: `Cliente Fictício QA ${sufixo}`, clienteTelefone });
    await lancar('A', a.id, [{ produtoId: agua.id, quantidade: 2 }, { produtoId: porcao.id, quantidade: 1 }, { produtoId: drink.id, quantidade: 2 }]);
    let d = await detalhe(a.id);

    const aguaA = achar(d, agua.id);
    await call('cancelar 1 água (imediato)', 'DELETE', `/api/operacao/comandas/${a.id}/itens/${aguaA.item.id}`, { quantidade: 1 });

    const porcaoA = achar(d, porcao.id);
    await call('cancelar porção (pendente)', 'DELETE', `/api/operacao/comandas/${a.id}/itens/${porcaoA.item.id}`, {});
    await call('cancelar porção de novo (recusado)', 'DELETE', `/api/operacao/comandas/${a.id}/itens/${porcaoA.item.id}`, {}, [409]);
    await call('cozinha confirma cancelamento da porção', 'PATCH', `/api/operacao/cozinha/${porcaoA.pedido.id}/itens/${porcaoA.item.id}/confirmar-cancelamento`, {});

    const drinkA = achar(d, drink.id);
    let atual = drinkA.pedido.status;
    for (const proximo of ['EM_PREPARO', 'PRONTO', 'ENTREGUE']) {
      await call(`bar.${proximo.toLowerCase()}`, 'PATCH', `/api/operacao/bar/${drinkA.pedido.id}/status`, { status: proximo, expectedStatus: atual });
      atual = proximo;
    }
    await call('cancelar 1 drink entregue', 'DELETE', `/api/operacao/comandas/${a.id}/itens/${drinkA.item.id}`, {
      quantidade: 1, quantidadeEsperada: 2, motivo: 'Cliente desistiu antes de beber', tratamentoEstoque: 'ERRO_LANCAMENTO', idempotencyKey: randomUUID(),
    });

    // ---- Comanda B: cancelamento do pedido inteiro ----
    const b = await abrir('B');
    await lancar('B', b.id, [{ produtoId: porcao.id, quantidade: 1 }]);
    d = await detalhe(b.id);
    const porcaoB = achar(d, porcao.id);
    await call('dono pede cancelamento do pedido', 'PATCH', `/api/operacao/cozinha/${porcaoB.pedido.id}/status`, { status: 'CANCELAMENTO_PENDENTE', expectedStatus: porcaoB.pedido.status });
    await call('cozinha confirma cancelamento do pedido', 'PATCH', `/api/operacao/cozinha/${porcaoB.pedido.id}/status`, { status: 'CANCELADO', expectedStatus: 'CANCELAMENTO_PENDENTE' });
    await call('cancelar comanda B (vazia)', 'POST', `/api/operacao/comandas/${b.id}/cancelar`, {});

    // ---- Comanda C: cancelar a comanda com pedido na fila ----
    const c = await abrir('C');
    await lancar('C', c.id, [{ produtoId: drink.id, quantidade: 1 }]);
    d = await detalhe(c.id);
    const drinkC = achar(d, drink.id);
    await call('cancelar comanda C', 'POST', `/api/operacao/comandas/${c.id}/cancelar`, {});
    await call('bar confirma cancelamento do pedido', 'PATCH', `/api/operacao/bar/${drinkC.pedido.id}/status`, { status: 'CANCELADO', expectedStatus: 'CANCELAMENTO_PENDENTE' });

    // ---- Fecha A e o caixa ----
    const final = await detalhe(a.id);
    const total = reais(Number(final.total));
    await call('comanda.fechar_pagamento', 'POST', `/api/operacao/comandas/${a.id}/pagamentos`, { pagamentos: [{ forma: 'PIX', valor: total }] });
    await call('caixa.fechar', 'POST', '/api/operacao/caixa/fechar', {
      pontoVendaId: pv, contadoDinheiro: trocoInicial, contadoPix: total, contadoCartaoDebito: 0, contadoCartaoCredito: 0, observacaoFechamento: 'Fechamento cenário QA cancelamentos',
    });
    return { total, comandas: { a: a.id, b: b.id, c: c.id } };
  } finally {
    if (!barJaLigado) await call('configuracao.desligar_bar', 'PATCH', '/api/cervejaria/configuracao-operacional', { barEnabled: false }).catch(() => undefined);
  }
}

try {
  const result = await main(process.argv[2]);
  console.log(JSON.stringify({ ok: true, ...result, steps }, null, 2));
} catch (error) {
  console.log(JSON.stringify({ ok: false, error: (error as Error).message, steps }, null, 2));
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
