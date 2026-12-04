/**
 * TAP-209 — cenário das áreas fora do balcão na trilha funcional, no DEV (API :3002).
 *
 *  1. Login com senha errada (recusado) e certo.
 *  2. Esqueci a senha: e-mail que não existe e e-mail do usuário do cenário.
 *  3. Redefinir senha: link inválido (recusado) e link válido (token criado aqui, nunca exibido).
 *  4. Cliente fictício: cadastrar, cadastrar de novo (recusado), alterar.
 *  5. Catálogo: produto, opcional; equipe: cadastrar atendente fictício; agenda; dashboard; eventos.
 *  6. Caixa: venda avulsa e comanda fechada como conta pendente, depois recebida. Fecha o caixa.
 *
 * Só DEV: recusa banco fora de localhost. Usuários sintéticos (qa-areas-*@example.invalid, senhas
 * aleatórias nunca exibidas), produtos "QA Trilha", cliente e agenda fictícios ficam no DEV.
 *
 * Uso: node --import ../scripts/node24-tsx-host.mjs --import tsx scripts/obs/functional-scenario-areas-dev.ts <pontoVendaId>
 */
import { randomBytes, randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { generateResetToken, hashResetToken } from '../../src/lib/tokens.js';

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

async function call<T = Record<string, unknown>>(step: string, method: string, path: string, body?: unknown, okStatuses = [200, 201, 204]): Promise<T> {
  const correlationId = randomUUID();
  const res = await fetch(BASE + path, {
    method,
    headers: { cookie, 'x-correlation-id': correlationId, ...(body !== undefined ? { 'content-type': 'application/json' } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data: unknown = text;
  try { data = JSON.parse(text); } catch { /* texto */ }
  const entry: Step = { step, method, path: path.split('?')[0]!, status: res.status, correlationId };
  steps.push(entry);
  const erro = typeof data === 'object' && data && 'error' in data ? String((data as { error: unknown }).error) : undefined;
  if (erro) entry.note = erro;
  if (!okStatuses.includes(res.status)) throw Object.assign(new Error(`${step}: HTTP ${res.status} ${erro ?? text.slice(0, 200)}`), { data });
  if (res.headers.getSetCookie().length) cookie = res.headers.getSetCookie().map((c) => c.split(';', 1)[0]).join('; ');
  return data as T;
}

const hoje = () => new Date().toISOString().slice(0, 10);

async function main(pontoVendaArg?: string) {
  if (!pontoVendaArg) throw new Error('Informe o pontoVendaId (empresa com caixa fechado).');
  const pontoVenda = await prisma.pontoVenda.findFirstOrThrow({ where: { id: pontoVendaArg, ativo: true }, select: { id: true, cervejariaId: true } });
  if (await prisma.sessaoCaixaOperacao.count({ where: { pontoVendaId: pontoVenda.id, status: 'ABERTO' } })) {
    throw new Error('Já existe caixa aberto neste ponto de venda; escolha outro.');
  }
  const pv = pontoVenda.id;
  const sufixo = randomUUID().slice(0, 4);

  // 1. Login
  let password = randomBytes(24).toString('base64url');
  const email = `qa-areas-${randomUUID().slice(0, 8)}@example.invalid`;
  const usuario = await prisma.usuario.create({ data: { nome: `QA Cenário Áreas ${sufixo}`, email, senhaHash: await bcrypt.hash(password, 10), papel: 'DONO', cervejariaId: pontoVenda.cervejariaId } });
  await call('login com senha errada', 'POST', '/api/auth/login', { email, senha: randomBytes(12).toString('base64url') }, [401]);
  await call('login', 'POST', '/api/auth/login', { email, senha: password });
  await call('sessao.consultar', 'GET', '/api/auth/me');
  await call('logout', 'POST', '/api/auth/logout', {});
  cookie = '';

  // 2-3. Esqueci / redefinir
  await call('esqueci a senha (e-mail inexistente)', 'POST', '/api/auth/forgot-password', { email: `qa-ninguem-${sufixo}@example.invalid` });
  await call('esqueci a senha (usuário do cenário)', 'POST', '/api/auth/forgot-password', { email });
  await call('redefinir com link inválido', 'POST', '/api/auth/reset-password', { token: randomBytes(32).toString('hex'), senha: randomBytes(12).toString('base64url') }, [400]);
  const rawToken = generateResetToken();
  await prisma.passwordResetToken.create({ data: { usuarioId: usuario.id, tokenHash: hashResetToken(rawToken), expiresAt: new Date(Date.now() + 10 * 60 * 1000) } });
  password = randomBytes(24).toString('base64url');
  await call('redefinir com link válido', 'POST', '/api/auth/reset-password', { token: rawToken, senha: password });
  await call('login com a senha nova', 'POST', '/api/auth/login', { email, senha: password });

  // 4. Cliente
  const telefone = `2790001${String(randomBytes(2).readUInt16BE(0) % 10000).padStart(4, '0')}`;
  const cliente = await call<{ id: string }>('cliente.criar', 'POST', '/api/clientes', { nome: `Cliente Fictício Áreas ${sufixo}`, telefone });
  await call('cliente.criar repetido (recusado)', 'POST', '/api/clientes', { nome: 'Outro nome', telefone }, [409]);
  await call('cliente.alterar', 'PATCH', `/api/clientes/${cliente.id}`, { nome: `Cliente Fictício Áreas ${sufixo} (alterado)` });
  await call('cliente.consultar', 'GET', `/api/clientes/${cliente.id}`);

  // 5. Catálogo, equipe, agenda, dashboard, eventos
  const cats = await call<{ categoriasPdv?: Array<{ id: string }> }>('produto.listar_categorias', 'GET', '/api/operacao/produtos/categorias');
  const categoriaPdvId = cats.categoriasPdv?.[0]?.id
    ?? (await call<{ id: string }>('produto.criar_categoria', 'POST', '/api/operacao/produtos/categorias', { nome: 'QA Trilha' })).id;
  const produto = await call<{ id: string }>('produto.criar', 'POST', '/api/operacao/produtos', {
    nome: `QA Trilha Áreas Água ${sufixo}`, categoriaPdvId, controlaEstoque: true, tipo: 'BEBIDA', formato: 'GARRAFA', precoUnit: 7, exigePreparo: false,
  });
  await call('estoque.entrada', 'POST', '/api/operacao/estoque/entrada', { pontoVendaId: pv, produtoId: produto.id, quantidade: 10, observacao: 'Reposição cenário QA áreas' });
  const opcional = await call<{ id: string }>('opcional.criar', 'POST', '/api/operacao/produtos/opcionais', { nome: `QA Gelo ${sufixo}`, preco: 0 }, [200, 201, 400]);
  if (opcional.id) await call('opcional.excluir', 'DELETE', `/api/operacao/produtos/opcionais/${opcional.id}`, undefined, [200, 204, 400, 409]);
  await call('equipe.listar', 'GET', '/api/usuarios');
  await call('equipe.cadastrar', 'POST', '/api/usuarios', {
    nome: `QA Atendente ${sufixo}`, email: `qa-areas-atendente-${randomUUID().slice(0, 8)}@example.invalid`, senha: randomBytes(12).toString('base64url'),
  });
  await call('agenda.criar', 'POST', '/api/operacao/agenda/agendas', {
    nome: `QA Agenda Áreas ${sufixo}`, diaSemana: new Date().getDay(), horaInicio: '18:00', horaFim: '23:00', primeiraData: hoje(), ultimaData: null,
  }, [200, 201, 400, 404, 409]);
  await call('agenda.listar_ocorrencias', 'GET', `/api/operacao/agenda/ocorrencias?inicio=${hoje()}&fim=${hoje()}`, undefined, [200, 400, 404, 409]);
  await call('dashboard.consultar', 'GET', '/api/operacao/dashboard');
  await call('evento.listar', 'GET', '/api/eventos', undefined, [200, 403, 404]);

  // 6. Caixa: venda avulsa e conta pendente
  await call('caixa.abrir', 'POST', '/api/operacao/caixa/abrir', { pontoVendaId: pv, trocoInicial: 50, produtoIds: [produto.id], confirmarDataDiferente: true });
  try {
    await call('venda_avulsa.registrar', 'POST', '/api/operacao/vendas', {
      pontoVendaId: pv, itens: [{ produtoId: produto.id, quantidade: 2 }], pagamentos: [{ forma: 'PIX', valor: 14 }],
    });
    const comanda = await call<{ id: string }>('comanda.abrir (fiado)', 'POST', '/api/operacao/comandas', { pontoVendaId: pv, tipo: 'APELIDO', identificador: `QA Fiado ${sufixo}`, clienteId: cliente.id });
    const nomeDepois = (await prisma.cliente.findUniqueOrThrow({ where: { id: cliente.id }, select: { nome: true } })).nome;
    if (!nomeDepois.endsWith('(alterado)')) throw new Error('abrir comanda só com clienteId renomeou o cliente');
    await call('comanda.lancar_itens (fiado)', 'POST', `/api/operacao/comandas/${comanda.id}/pedidos`, { idempotencyKey: randomUUID(), itens: [{ produtoId: produto.id, quantidade: 1 }] });
    await call('comanda.fechar como pendente', 'POST', `/api/operacao/comandas/${comanda.id}/pagamentos`, { deixarPendente: true });
    const conta = await prisma.contaReceber.findFirstOrThrow({ where: { comandaId: comanda.id }, select: { id: true } });
    await call('conta_pendente.listar', 'GET', '/api/operacao/contas-pendentes');
    await call('conta_pendente.receber parcial', 'POST', `/api/operacao/contas-pendentes/${conta.id}/pagamentos`, { pontoVendaId: pv, pagamentos: [{ forma: 'DINHEIRO', valor: 3 }] });
    await call('conta_pendente.receber acima do saldo (recusado)', 'POST', `/api/operacao/contas-pendentes/${conta.id}/pagamentos`, { pontoVendaId: pv, pagamentos: [{ forma: 'PIX', valor: 50 }] }, [400]);
    await call('conta_pendente.receber restante', 'POST', `/api/operacao/contas-pendentes/${conta.id}/pagamentos`, { pontoVendaId: pv, pagamentos: [{ forma: 'PIX', valor: 4 }] });
  } finally {
    await call('caixa.fechar', 'POST', '/api/operacao/caixa/fechar', {
      pontoVendaId: pv, contadoDinheiro: 53, contadoPix: 18, contadoCartaoDebito: 0, contadoCartaoCredito: 0, observacaoFechamento: 'Fechamento cenário QA áreas',
    }, [200, 201, 400, 409]);
  }
  return { usuarioId: usuario.id, clienteId: cliente.id, produtoId: produto.id };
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
