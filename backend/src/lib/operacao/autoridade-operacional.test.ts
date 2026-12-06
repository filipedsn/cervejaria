import assert from 'node:assert/strict';
import test from 'node:test';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { JwtPayload } from '../../types/auth.js';
import {
  guardarAutoridadeDaRequisicao,
  lerAutoridadeOperacional,
  type AutoridadeOperacional,
} from './autoridade-operacional.js';
import { requirePermissao, usuarioPodeCancelarItemEntregue } from './permissoes.js';

// TAP-222: papel e permissões são lidos uma vez por requisição (na autenticação);
// as guardas seguintes não voltam ao banco.

function usuario(): JwtPayload {
  return { sub: 'qa-tap222-usuario', email: 'qa@example.invalid', nome: 'QA', papel: 'ATENDENTE', cervejariaId: 'tenant-a', pwdAt: 1 };
}

function bancoContando(linha: AutoridadeOperacional | null) {
  const leituras = { total: 0 };
  const db = {
    usuario: {
      findUnique: async () => {
        leituras.total += 1;
        return linha;
      },
    },
  };
  return { db: db as never, leituras };
}

function comPermissoesIndividuais(fn: () => Promise<void>) {
  return async () => {
    const previous = process.env.PDV_INDIVIDUAL_PERMISSIONS_ENABLED;
    process.env.PDV_INDIVIDUAL_PERMISSIONS_ENABLED = '1';
    try {
      await fn();
    } finally {
      if (previous === undefined) delete process.env.PDV_INDIVIDUAL_PERMISSIONS_ENABLED;
      else process.env.PDV_INDIVIDUAL_PERMISSIONS_ENABLED = previous;
    }
  };
}

const linhaAtendente: AutoridadeOperacional = {
  papel: 'ATENDENTE',
  cervejariaId: 'tenant-a',
  permissoesOperacao: ['command.item.cancel', 'command.item.cancel.delivered', 'command.close', 'payment.receive'],
};

test('usuário da requisição: várias verificações de permissão não refazem a consulta', comPermissoesIndividuais(async () => {
  const user = usuario();
  guardarAutoridadeDaRequisicao(user, linhaAtendente);
  const { db, leituras } = bancoContando(null);

  // Duas permissões verificadas em sequência, três vezes.
  for (let i = 0; i < 3; i += 1) assert.equal(await usuarioPodeCancelarItemEntregue(user, db), true);
  assert.equal(await lerAutoridadeOperacional(user, db), await lerAutoridadeOperacional(user, db));
  assert.equal(leituras.total, 0);
}));

test('guarda com várias permissões usa a linha da requisição, não o banco', comPermissoesIndividuais(async () => {
  const user = usuario();
  guardarAutoridadeDaRequisicao(user, linhaAtendente);
  const app = { httpErrors: { forbidden: (message: string) => Object.assign(new Error(message), { statusCode: 403 }) } } as unknown as FastifyInstance;
  const request = { user } as unknown as FastifyRequest;

  // O usuário sintético não existe no banco: só passa se a guarda usar a linha guardada.
  await requirePermissao(app, ['command.close', 'payment.receive'])(request);
  await assert.rejects(requirePermissao(app, ['command.close', 'cash.values.read'])(request), { statusCode: 403 });
}));

test('a linha guardada não é alterada por quem a lê e vale só para aquele objeto de usuário', async () => {
  const user = usuario();
  const persistida = { ...linhaAtendente, permissoesOperacao: [...linhaAtendente.permissoesOperacao] };
  guardarAutoridadeDaRequisicao(user, persistida);
  persistida.permissoesOperacao.push('cash.values.read');

  const { db, leituras } = bancoContando({ ...linhaAtendente, permissoesOperacao: [] });
  assert.equal((await lerAutoridadeOperacional(user, db))?.permissoesOperacao.includes('cash.values.read'), false);
  assert.equal(leituras.total, 0);

  // Uma cópia do payload (ou o usuário de um socket) não herda o cache.
  assert.deepEqual((await lerAutoridadeOperacional({ ...user }, db))?.permissoesOperacao, []);
  assert.equal(leituras.total, 1);
});

test('sem leitura da autenticação (socket), cada verificação consulta o banco', comPermissoesIndividuais(async () => {
  const user = usuario();
  const { db, leituras } = bancoContando(linhaAtendente);

  assert.equal(await usuarioPodeCancelarItemEntregue(user, db), true);
  assert.equal(leituras.total, 2);

  const { db: semLinha } = bancoContando(null);
  assert.equal(await usuarioPodeCancelarItemEntregue(usuario(), semLinha), false);
}));
