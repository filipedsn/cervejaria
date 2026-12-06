import assert from 'node:assert/strict';
import test from 'node:test';
import Fastify from 'fastify';
import sensible from '@fastify/sensible';
import type { JwtPayload } from '../../types/auth.js';
import { PERMISSOES_OPERACAO, requirePermissao, usuarioPode, type PermissaoOperacao } from './permissoes.js';

// TAP-216: a autorização não pode depender de flag de ambiente nem do formato
// da DATABASE_URL. Cada cenário roda com as flags apagadas, desligadas e com
// URLs que a trava de ativação do PDV recusaria.
// As flags do PDV canônico saíram no TAP-220; resta a flag antiga de permissões.
const FLAG_KEYS = ['PDV_INDIVIDUAL_PERMISSIONS_ENABLED', 'DATABASE_URL', 'NODE_ENV'] as const;
const AMBIENTES: Record<string, Partial<Record<(typeof FLAG_KEYS)[number], string>>> = {
  'sem nenhuma flag': {},
  'flag antiga de permissões em 0': { PDV_INDIVIDUAL_PERMISSIONS_ENABLED: '0' },
  'banco pelo nome do contêiner': { NODE_ENV: 'production', DATABASE_URL: 'postgresql://fixture:fixture@cervejaria-db:5432/cervejaria' },
  'banco DEV em porta diferente': { NODE_ENV: 'development', DATABASE_URL: 'postgresql://fixture:fixture@localhost:5432/cervejaria_dev' },
  'URL inválida': { NODE_ENV: 'development', DATABASE_URL: 'nao-e-url' },
};

function comAmbiente(env: Partial<Record<(typeof FLAG_KEYS)[number], string>>, fn: () => Promise<void>) {
  return async () => {
    const previous = Object.fromEntries(FLAG_KEYS.map(key => [key, process.env[key]]));
    for (const key of FLAG_KEYS) delete process.env[key];
    Object.assign(process.env, env);
    try {
      await fn();
    } finally {
      for (const key of FLAG_KEYS) {
        if (previous[key] === undefined) delete process.env[key];
        else process.env[key] = previous[key];
      }
    }
  };
}

type Persistido = { papel: JwtPayload['papel']; cervejariaId: string | null; permissoesOperacao: string[]; podeDarDescontoOperacao?: boolean };

function dbCom(usuarios: Record<string, Persistido>) {
  return {
    usuario: {
      findUnique: async ({ where }: { where: { id: string } }) => usuarios[where.id] ?? null,
      findFirst: async () => { throw new Error('a autorização não pode cair no caminho legado'); },
    },
  } as never;
}

const TENANT = 'tenant-fixture-a';
const OUTRO_TENANT = 'tenant-fixture-b';
const usuarios: Record<string, Persistido> = {
  dono: { papel: 'DONO', cervejariaId: TENANT, permissoesOperacao: [] },
  atendenteSem: { papel: 'ATENDENTE', cervejariaId: TENANT, permissoesOperacao: [], podeDarDescontoOperacao: true },
  atendenteCom: { papel: 'ATENDENTE', cervejariaId: TENANT, permissoesOperacao: ['payment.receive', 'command.close'] },
  admin: { papel: 'ADMIN', cervejariaId: null, permissoesOperacao: [] },
  donoDeOutraEmpresa: { papel: 'DONO', cervejariaId: OUTRO_TENANT, permissoesOperacao: [] },
};
const db = dbCom(usuarios);

function jwt(sub: string, papel: JwtPayload['papel'], cervejariaId: string | null): JwtPayload {
  return { sub, papel, cervejariaId, email: 'fixture@example.invalid', nome: 'Fixture', pwdAt: 0 };
}

const DONO = jwt('dono', 'DONO', TENANT);
const ATENDENTE_SEM = jwt('atendenteSem', 'ATENDENTE', TENANT);
const ATENDENTE_COM = jwt('atendenteCom', 'ATENDENTE', TENANT);
const ADMIN = jwt('admin', 'ADMIN', null);

for (const [nome, env] of Object.entries(AMBIENTES)) {
  test(`usuarioPode nega por padrão (${nome})`, comAmbiente(env, async () => {
    for (const permissao of PERMISSOES_OPERACAO) {
      assert.equal(await usuarioPode(DONO, permissao, db), true, `DONO: ${permissao}`);
      assert.equal(await usuarioPode(ATENDENTE_SEM, permissao, db), false, `ATENDENTE sem lista: ${permissao}`);
      assert.equal(await usuarioPode(ADMIN, permissao, db), false, `ADMIN sem empresa: ${permissao}`);
      const esperado = usuarios.atendenteCom.permissoesOperacao.includes(permissao);
      assert.equal(await usuarioPode(ATENDENTE_COM, permissao, db), esperado, `ATENDENTE com lista: ${permissao}`);
    }
  }));

  test(`requirePermissao responde 403 a quem não tem a chave (${nome})`, comAmbiente(env, async () => {
    const app = Fastify();
    await app.register(sensible);
    const atores: Record<string, JwtPayload> = { dono: DONO, atendenteSem: ATENDENTE_SEM, atendenteCom: ATENDENTE_COM, admin: ADMIN };
    app.addHook('onRequest', async (request) => {
      const ator = atores[String(request.headers['x-ator'])];
      if (ator) request.user = ator;
    });
    const rota = (permissao: PermissaoOperacao | PermissaoOperacao[]) => ({ preHandler: [requirePermissao(app, permissao, db)] });
    app.post('/receber', rota('payment.receive'), async () => ({ ok: true }));
    app.post('/fechar-caixa', rota('cash.close'), async () => ({ ok: true }));
    app.post('/fechar-com-pagamento', rota(['command.close', 'payment.receive']), async () => ({ ok: true }));
    try {
      const status = async (ator: string, url: string) => (await app.inject({ method: 'POST', url, headers: { 'x-ator': ator } })).statusCode;
      assert.equal(await status('dono', '/receber'), 200);
      assert.equal(await status('dono', '/fechar-caixa'), 200);
      assert.equal(await status('atendenteSem', '/receber'), 403);
      assert.equal(await status('atendenteSem', '/fechar-caixa'), 403);
      assert.equal(await status('atendenteCom', '/receber'), 200);
      assert.equal(await status('atendenteCom', '/fechar-caixa'), 403);
      assert.equal(await status('atendenteCom', '/fechar-com-pagamento'), 200);
      assert.equal(await status('admin', '/receber'), 403);
    } finally {
      await app.close();
    }
  }));
}

test('desconto segue só a lista: o booleano legado não concede discount.apply', comAmbiente({}, async () => {
  assert.equal(usuarios.atendenteSem.podeDarDescontoOperacao, true);
  assert.equal(await usuarioPode(ATENDENTE_SEM, 'discount.apply', db), false);
}));

test('o papel do token não vale sem o papel persistido na mesma empresa', comAmbiente({}, async () => {
  // Token diz DONO, mas o banco diz ATENDENTE sem lista.
  assert.equal(await usuarioPode(jwt('atendenteSem', 'DONO', TENANT), 'cash.close', db), false);
  // DONO de outra empresa não opera nesta.
  assert.equal(await usuarioPode(jwt('donoDeOutraEmpresa', 'DONO', TENANT), 'cash.close', db), false);
  // Usuário apagado não passa.
  assert.equal(await usuarioPode(jwt('inexistente', 'DONO', TENANT), 'cash.close', db), false);
}));
