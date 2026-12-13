import assert from 'node:assert/strict';
import test from 'node:test';
import Fastify from 'fastify';
import sensible from '@fastify/sensible';
import type { JwtPayload } from '../types/auth.js';
import { guardarAutoridadeDaRequisicao } from '../lib/operacao/autoridade-operacional.js';
import { clientesRoutes } from './clientes.js';

// TAP-234: estar logado não basta para consultar nem cadastrar cliente.
// Sobe as rotas reais; só a autenticação é simulada, com a autoridade que ela leria do banco.

const TENANT = 'tenant-fixture-a';
/** Recusado antes de qualquer consulta: prova que a permissão liberou sem precisar de banco. */
const TELEFONE_INVALIDO = { nome: 'Cliente QA', telefone: '123' };

async function appCom(papel: JwtPayload['papel'], permissoesOperacao: string[]) {
  const app = Fastify();
  await app.register(sensible);
  app.decorate('authenticate', async (request) => {
    const user: JwtPayload = { sub: 'fixture', papel, cervejariaId: TENANT, email: 'fixture@example.invalid', nome: 'Fixture', pwdAt: 0 };
    guardarAutoridadeDaRequisicao(user, { papel, cervejariaId: TENANT, permissoesOperacao });
    request.user = user;
  });
  const rotas: Array<{ method: string; url: string }> = [];
  app.addHook('onRoute', ({ method, url }) => {
    for (const item of [method].flat()) if (item !== 'HEAD') rotas.push({ method: item, url });
  });
  await app.register(clientesRoutes, { prefix: '/api/clientes' });
  return { app, rotas };
}

async function findOrCreate(papel: JwtPayload['papel'], permissoes: string[]) {
  const { app } = await appCom(papel, permissoes);
  try {
    return await app.inject({ method: 'POST', url: '/api/clientes/find-or-create', payload: TELEFONE_INVALIDO });
  } finally {
    await app.close();
  }
}

test('find-or-create recusa atendente sem clients.manage', async () => {
  assert.equal((await findOrCreate('ATENDENTE', [])).statusCode, 403);
  assert.equal((await findOrCreate('ATENDENTE', ['command.read', 'command.operate', 'payment.receive'])).statusCode, 403);
});

test('find-or-create segue liberado para o dono e para quem tem clients.manage', async () => {
  for (const resposta of [await findOrCreate('DONO', []), await findOrCreate('ATENDENTE', ['clients.manage'])]) {
    assert.equal(resposta.statusCode, 400);
    assert.equal(resposta.json().error, 'Telefone inválido');
  }
});

test('nenhuma rota de clientes atende funcionário sem permissão', async () => {
  const { app, rotas } = await appCom('ATENDENTE', []);
  try {
    assert.ok(rotas.length >= 9, `rotas registradas: ${rotas.length}`);
    for (const { method, url } of rotas) {
      const resposta = await app.inject({ method: method as 'GET', url: url.replace(':id', 'cliente-fixture'), ...(method === 'GET' || method === 'DELETE' ? {} : { payload: TELEFONE_INVALIDO }) });
      assert.equal(resposta.statusCode, 403, `${method} ${url}`);
    }
  } finally {
    await app.close();
  }
});
