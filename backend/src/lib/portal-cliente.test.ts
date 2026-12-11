import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Prisma } from '@prisma/client';
import {
  ClientePortalInativoError,
  ClientePortalNomeObrigatorioError,
  lookupClientePortalPorTelefone,
  registerClientePortalPdv,
} from './portal-cliente.js';

/** TAP-212: o portal é público. Quem sabe o telefone de alguém não lê o nome nem altera o cadastro. */

type ClienteFake = { id: string; nome: string; telefone: string; optInMarketing: boolean; ativo: boolean };

function fakeTx(existente?: ClienteFake) {
  const escritas: string[] = [];
  const tx = {
    $executeRaw: async () => 0,
    $queryRaw: async () => (existente ? [{ id: existente.id, ativo: existente.ativo }] : []),
    cliente: {
      findUniqueOrThrow: async () => existente,
      update: async () => { escritas.push('update'); return existente; },
      upsert: async () => { escritas.push('upsert'); return existente; },
      create: async ({ data }: { data: Record<string, unknown> }) => { escritas.push('create'); return { id: 'novo', ...data }; },
    },
  };
  return { tx: tx as unknown as Prisma.TransactionClient, escritas };
}

const fixo: ClienteFake = { id: 'c1', nome: 'Cliente Cadastrado', telefone: '11999990000', optInMarketing: true, ativo: true };

test('lookup só diz se o telefone tem cadastro, sem devolver o nome', async () => {
  const db = { cliente: { findFirst: async () => ({ id: 'c1' }) } } as never;
  const achado = await lookupClientePortalPorTelefone('emp', '(11) 99999-0000', db);
  assert.deepEqual(achado, { encontrado: true });
  assert.equal('nome' in achado, false);

  const vazio = { cliente: { findFirst: async () => null } } as never;
  assert.deepEqual(await lookupClientePortalPorTelefone('emp', '(11) 99999-0000', vazio), { encontrado: false });
  assert.deepEqual(await lookupClientePortalPorTelefone('emp', '123', vazio), { encontrado: false });
});

test('cliente existente: o portal não altera nome nem consentimento, mesmo com outro nome digitado', async () => {
  const { tx, escritas } = fakeTx({ ...fixo });
  const cliente = await registerClientePortalPdv(tx, { cervejariaId: 'emp', nome: 'Outra Pessoa', telefone: fixo.telefone });
  assert.deepEqual(escritas, []);
  assert.equal(cliente.nome, 'Cliente Cadastrado');
  assert.equal(cliente.optInMarketing, true);
});

test('cliente existente abre comanda sem informar nome', async () => {
  const { tx, escritas } = fakeTx({ ...fixo });
  const cliente = await registerClientePortalPdv(tx, { cervejariaId: 'emp', telefone: fixo.telefone });
  assert.equal(cliente.id, 'c1');
  assert.deepEqual(escritas, []);
});

test('cliente novo precisa de nome; com nome, é criado sem consentimento de marketing', async () => {
  const semNome = fakeTx();
  await assert.rejects(registerClientePortalPdv(semNome.tx, { cervejariaId: 'emp', telefone: '11988887777' }), ClientePortalNomeObrigatorioError);
  await assert.rejects(registerClientePortalPdv(semNome.tx, { cervejariaId: 'emp', nome: ' a ', telefone: '11988887777' }), ClientePortalNomeObrigatorioError);
  assert.deepEqual(semNome.escritas, []);

  const comNome = fakeTx();
  const criado = await registerClientePortalPdv(comNome.tx, { cervejariaId: 'emp', nome: 'maria souza', telefone: '11988887777' });
  assert.deepEqual(comNome.escritas, ['create']);
  assert.equal(criado.optInMarketing, false);
  assert.equal(criado.cadastradoVia, 'AUTO_ATENDIMENTO');
});

test('cliente inativo continua barrado', async () => {
  const { tx } = fakeTx({ ...fixo, ativo: false });
  await assert.rejects(registerClientePortalPdv(tx, { cervejariaId: 'emp', telefone: fixo.telefone }), ClientePortalInativoError);
});
