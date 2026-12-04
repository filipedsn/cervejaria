/**
 * TAP-209 — cenário ponta a ponta da trilha funcional no DEV (API :3002).
 *
 * Estoque de 3 produtos (cozinha, bar, entrega direta) → abre caixa → abre
 * comanda com cliente fictício → lança os 3 itens → cozinha e bar avançam até ENTREGUE → fecha a
 * comanda em 2 formas de pagamento → fecha o caixa. Cada passo é uma ação
 * real da API e vira um documento em logs-functional.otel-dev.
 *
 * Só DEV: recusa banco fora de localhost. Usa um DONO sintético
 * (qa-cenario-*@example.invalid, senha aleatória nunca exibida) e produtos
 * "QA Trilha"; se o Bar estava desligado na empresa, liga para o teste e
 * desliga no fim. O usuário fica no DEV (caixa e comanda o referenciam).
 *
 * Uso: node --import ../scripts/node24-tsx-host.mjs --import tsx scripts/obs/functional-scenario-caixa-dev.ts [pontoVendaId]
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
  return data as T;
}

const reais = (n: number) => Math.round(n * 100) / 100;

async function main(pontoVendaArg?: string) {
  if (!pontoVendaArg) throw new Error('Informe o pontoVendaId (empresa com cozinha ligada e caixa fechado).');
  const pontoVenda = await prisma.pontoVenda.findFirstOrThrow({ where: { id: pontoVendaArg, ativo: true }, select: { id: true, cervejariaId: true } });
  // Pré-condição: não mexer em caixa aberto por outra pessoa.
  if (await prisma.sessaoCaixaOperacao.count({ where: { pontoVendaId: pontoVenda.id, status: 'ABERTO' } })) {
    throw new Error('Já existe caixa aberto neste ponto de venda; escolha outro.');
  }

  const password = randomBytes(24).toString('base64url');
  const email = `qa-cenario-${randomUUID().slice(0, 8)}@example.invalid`;
  await prisma.usuario.create({ data: { nome: 'QA Cenário Caixa', email, senhaHash: await bcrypt.hash(password, 10), papel: 'DONO', cervejariaId: pontoVenda.cervejariaId } });
  const login = await fetch(`${BASE}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, senha: password }) });
  if (!login.ok) throw new Error(`login ${login.status}`);
  cookie = login.headers.getSetCookie().map((c) => c.split(';', 1)[0]).join('; ');
  const pv = pontoVenda.id;

  const config = await call<{ enablements?: { bar?: boolean } }>('configuracao.consultar', 'GET', '/api/cervejaria/configuracao-operacional');
  const barJaLigado = config.enablements?.bar === true;
  if (!barJaLigado) await call('configuracao.ligar_bar', 'PATCH', '/api/cervejaria/configuracao-operacional', { barEnabled: true });

  try {
    const sufixo = randomUUID().slice(0, 4);
    const cats = await call<unknown>('produto.categorias', 'GET', '/api/operacao/produtos/categorias');
    const lista = ((cats as { categoriasPdv?: unknown[] }).categoriasPdv ?? []) as Array<{ id: string; nome?: string }>;
    const categoriaPdvId = lista[0]?.id
      ?? (await call<{ id: string }>('produto.criar_categoria', 'POST', '/api/operacao/produtos/categorias', { nome: 'QA Trilha' })).id;
    const criar = (nome: string, extra: Record<string, unknown>) => call<{ id: string }>(`produto.criar (${nome})`, 'POST', '/api/operacao/produtos', {
      nome: `QA Trilha ${nome} ${sufixo}`, categoriaPdvId, controlaEstoque: true, ...extra,
    });
    const cozinha = await criar('Porção', { tipo: 'COMIDA', precoUnit: 42.9, exigePreparo: true, estacaoPreparo: 'COZINHA' });
    const bar = await criar('Drink', { tipo: 'BEBIDA', formato: 'OUTRO', precoUnit: 28.5, exigePreparo: true, estacaoPreparo: 'BAR' });
    const direto = await criar('Água', { tipo: 'BEBIDA', formato: 'GARRAFA', precoUnit: 6, exigePreparo: false });
    const produtos = [cozinha, bar, direto];

    for (const [i, p] of produtos.entries()) {
      await call(`estoque.entrada (${['cozinha', 'bar', 'direto'][i]})`, 'POST', '/api/operacao/estoque/entrada', { pontoVendaId: pv, produtoId: p.id, quantidade: 20, observacao: 'Reposição cenário QA' });
    }

    const trocoInicial = 100;
    await call('caixa.abrir', 'POST', '/api/operacao/caixa/abrir', { pontoVendaId: pv, trocoInicial, produtoIds: produtos.map((p) => p.id), confirmarDataDiferente: true });

    // Cliente fictício (nome QA, telefone aleatório) para a trilha mostrar nome e telefone.
    const clienteTelefone = `2790000${String(randomBytes(2).readUInt16BE(0) % 10000).padStart(4, '0')}`;
    const comanda = await call<{ id: string }>('comanda.abrir', 'POST', '/api/operacao/comandas', {
      pontoVendaId: pv, tipo: 'APELIDO', identificador: `QA Trilha ${sufixo}`, clienteNome: `Cliente Fictício QA ${sufixo}`, clienteTelefone,
    });
    await call('comanda.lancar_itens', 'POST', `/api/operacao/comandas/${comanda.id}/pedidos`, {
      idempotencyKey: randomUUID(),
      itens: [
        { produtoId: cozinha.id, quantidade: 1, observacao: 'sem cebola' },
        { produtoId: bar.id, quantidade: 2 },
        { produtoId: direto.id, quantidade: 1 },
      ],
    });

    for (const estacao of ['cozinha', 'bar'] as const) {
      const fila = await call<Array<{ id: string; comandaId?: string; comanda?: { id: string }; status: string }>>(`${estacao}.fila`, 'GET', `/api/operacao/${estacao}`);
      const pedidos = (Array.isArray(fila) ? fila : ((fila as unknown as { pedidos?: unknown[] }).pedidos ?? []) as typeof fila)
        .filter((p) => (p.comanda?.id ?? p.comandaId) === comanda.id);
      if (!pedidos.length) throw new Error(`${estacao}: pedido da comanda não apareceu na fila`);
      for (const pedido of pedidos) {
        let atual = pedido.status;
        for (const proximo of ['EM_PREPARO', 'PRONTO', 'ENTREGUE']) {
          if (atual === proximo || atual === 'ENTREGUE') continue;
          await call(`${estacao}.${proximo.toLowerCase()}`, 'PATCH', `/api/operacao/${estacao}/${pedido.id}/status`, { status: proximo, expectedStatus: atual });
          atual = proximo;
        }
      }
    }

    const detalhe = await call<{ total: number }>('comanda.consultar', 'GET', `/api/operacao/comandas/${comanda.id}`);
    const total = reais(Number(detalhe.total));
    const pix = reais(Math.floor((total / 2) * 100) / 100);
    const dinheiro = reais(total - pix);
    const recebido = Math.ceil(dinheiro / 10) * 10;
    await call('comanda.fechar_pagamento', 'POST', `/api/operacao/comandas/${comanda.id}/pagamentos`, {
      pagamentos: [{ forma: 'PIX', valor: pix }, { forma: 'DINHEIRO', valor: dinheiro, valorRecebido: recebido }],
    });

    await call('caixa.fechar', 'POST', '/api/operacao/caixa/fechar', {
      pontoVendaId: pv, contadoDinheiro: reais(trocoInicial + dinheiro), contadoPix: pix, contadoCartaoDebito: 0, contadoCartaoCredito: 0, observacaoFechamento: 'Fechamento cenário QA trilha funcional',
    });
    return { email, total, pix, dinheiro, recebido };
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
