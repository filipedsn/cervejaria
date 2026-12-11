import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';
import {
  anonimizarClienteNoBanco,
  anonimizarJson,
  ClienteAnonimizarError,
  isClienteAnonimizado,
  NOME_CLIENTE_ANONIMIZADO,
} from './cliente-anonimizar.js';

// Dados fictícios, claramente falsos.
const NOME = 'Fulano Ficticio Teste';
const TELEFONE = '00900000001';
const EMAIL = 'fulano.ficticio@example.invalid';

type Row = Record<string, unknown>;

function fakeDb(seed: { cliente: Row; comandas: Row[]; itens: Row[]; pagamentos: Row[]; contas?: Row[]; transacoes: Row[] }) {
  const state = {
    cliente: { ...seed.cliente },
    comandas: seed.comandas.map((c) => ({ ...c })),
    itens: seed.itens.map((i) => ({ ...i })),
    pagamentos: seed.pagamentos.map((p) => ({ ...p })),
    contas: (seed.contas ?? []).map((c) => ({ ...c })),
    transacoes: seed.transacoes.map((t) => ({ ...t })),
  };
  const matchTransacao = (t: Row, where: Row) => {
    if (where.cervejariaId && t.cervejariaId !== where.cervejariaId) return false;
    if ('entidadeId' in where) return t.entidadeId === where.entidadeId;
    if ('metadata' in where) {
      const filtro = where.metadata as { path: string[]; equals: unknown };
      return (t.metadata as Row)?.[filtro.path[0]] === filtro.equals;
    }
    if ('comandaId' in where) return ((where.comandaId as { in: string[] }).in).includes(t.comandaId as string);
    return true;
  };
  const db = {
    cliente: {
      findFirst: async ({ where }: { where: Row }) => (state.cliente.id === where.id && state.cliente.cervejariaId === where.cervejariaId ? { ...state.cliente } : null),
      update: async ({ data }: { data: Row }) => { Object.assign(state.cliente, data); return { ...state.cliente }; },
    },
    comanda: {
      findMany: async ({ where }: { where: Row }) => state.comandas.filter((c) => c.clienteId === where.clienteId).map((c) => ({ ...c })),
      updateMany: async ({ where, data }: { where: { id: { in: string[] }; clienteId: string }; data: Row }) => {
        let count = 0;
        for (const c of state.comandas) if (where.id.in.includes(c.id as string) && c.clienteId === where.clienteId) { Object.assign(c, data); count += 1; }
        return { count };
      },
    },
    contaReceber: {
      findMany: async ({ where }: { where: Row }) => state.contas.filter((c) => c.clienteId === where.clienteId).map((c) => ({
        valorOriginal: c.valorOriginal,
        pagamentos: state.pagamentos.filter((p) => p.contaReceberId === c.id).map((p) => ({ valor: p.valor })),
      })),
    },
    transacaoLog: {
      findMany: async ({ where }: { where: Row }) => state.transacoes.filter((t) => matchTransacao(t, where)).map((t) => ({ id: t.id, metadata: t.metadata })),
      update: async ({ where, data }: { where: { id: string }; data: Row }) => {
        const t = state.transacoes.find((x) => x.id === where.id)!;
        Object.assign(t, data);
        return t;
      },
    },
  };
  return { db: db as never, state };
}

function cenario(extra: { comandaAberta?: boolean; contaPendente?: boolean } = {}) {
  return fakeDb({
    cliente: {
      id: 'cli-1', cervejariaId: 'emp-1', nome: NOME, telefone: TELEFONE, email: EMAIL,
      dataNascimento: new Date('1990-01-01T00:00:00.000Z'), optInMarketing: true, optInEm: new Date(),
      observacoes: 'gosta de IPA', ativo: true, isSistema: false,
    },
    comandas: [
      { id: 'cmd-1', clienteId: 'cli-1', status: 'FECHADA', identificador: NOME, total: 30 },
      { id: 'cmd-2', clienteId: 'cli-1', status: 'FECHADA', identificador: 'Mesa 4', total: 12 },
      { id: 'cmd-3', clienteId: 'cli-1', status: extra.comandaAberta ? 'ABERTA' : 'CANCELADA', identificador: NOME, total: 0 },
    ],
    itens: [
      { id: 'it-1', comandaId: 'cmd-1' }, { id: 'it-2', comandaId: 'cmd-1' }, { id: 'it-3', comandaId: 'cmd-2' },
    ],
    pagamentos: [
      { id: 'pg-1', comandaId: 'cmd-1', valor: 30 },
      { id: 'pg-2', comandaId: 'cmd-2', valor: 12, contaReceberId: 'cr-1' },
    ],
    contas: [{ id: 'cr-1', clienteId: 'cli-1', valorOriginal: extra.contaPendente ? 20 : 12 }],
    transacoes: [
      {
        id: 'tx-1', cervejariaId: 'emp-1', comandaId: 'cmd-1', entidadeId: null,
        metadata: {
          clienteId: 'cli-1', clienteNome: NOME, telefone: TELEFONE, email: EMAIL, total: 30,
          payload: { id: 'cmd-1', identificador: NOME, cliente: { id: 'cli-1', nome: NOME, telefone: TELEFONE, email: EMAIL, optInMarketing: true }, itens: [{ nome: 'Chope IPA' }] },
        },
      },
      { id: 'tx-2', cervejariaId: 'emp-1', comandaId: 'cmd-2', entidadeId: null, metadata: { numero: 7, formaPagamento: 'PIX' } },
      { id: 'tx-outra-empresa', cervejariaId: 'emp-2', comandaId: 'cmd-1', entidadeId: null, metadata: { clienteNome: NOME } },
    ],
  });
}

describe('anonimizar cliente (LGPD, TAP-227)', () => {
  it('apaga os dados pessoais e mantém as vendas (comandas, itens, pagamentos)', async () => {
    const { db, state } = cenario();
    const vendasAntes = { comandas: state.comandas.length, itens: state.itens.length, pagamentos: state.pagamentos.length, total: state.comandas.reduce((s, c) => s + (c.total as number), 0) };

    const r = await anonimizarClienteNoBanco(db, { cervejariaId: 'emp-1', clienteId: 'cli-1' });

    assert.deepEqual(r, { clienteId: 'cli-1', jaAnonimizado: false, comandasMantidas: 3, identificadoresTrocados: 2, registrosLimpos: 1 });
    assert.equal(state.cliente.nome, NOME_CLIENTE_ANONIMIZADO);
    for (const campo of ['telefone', 'email', 'dataNascimento', 'optInEm', 'observacoes']) assert.equal(state.cliente[campo], null, campo);
    assert.equal(state.cliente.optInMarketing, false);
    assert.equal(state.cliente.ativo, false);
    assert.equal(isClienteAnonimizado(state.cliente as never), true);

    assert.deepEqual({ comandas: state.comandas.length, itens: state.itens.length, pagamentos: state.pagamentos.length, total: state.comandas.reduce((s, c) => s + (c.total as number), 0) }, vendasAntes);
    assert.deepEqual(state.comandas.map((c) => c.identificador), [NOME_CLIENTE_ANONIMIZADO, 'Mesa 4', NOME_CLIENTE_ANONIMIZADO]);
    assert.ok(state.comandas.every((c) => c.clienteId === 'cli-1'), 'as vendas continuam ligadas ao cadastro');

    const tx1 = JSON.stringify(state.transacoes.find((t) => t.id === 'tx-1')!.metadata);
    assert.ok(!tx1.includes(NOME) && !tx1.includes(TELEFONE) && !tx1.includes(EMAIL), tx1);
    assert.match(tx1, /"total":30/);
    assert.match(tx1, /Chope IPA/);
    assert.deepEqual(state.transacoes.find((t) => t.id === 'tx-2')!.metadata, { numero: 7, formaPagamento: 'PIX' });
    assert.deepEqual(state.transacoes.find((t) => t.id === 'tx-outra-empresa')!.metadata, { clienteNome: NOME }, 'outra empresa não é tocada');
  });

  it('é idempotente: a segunda chamada não muda nada', async () => {
    const { db, state } = cenario();
    await anonimizarClienteNoBanco(db, { cervejariaId: 'emp-1', clienteId: 'cli-1' });
    const depois = JSON.stringify(state);
    const r = await anonimizarClienteNoBanco(db, { cervejariaId: 'emp-1', clienteId: 'cli-1' });
    assert.equal(r.jaAnonimizado, true);
    assert.equal(r.comandasMantidas, 3);
    assert.equal(JSON.stringify(state), depois);
  });

  it('recusa comanda aberta, conta pendente, cliente de outra empresa e cliente de sistema', async () => {
    const aberta = cenario({ comandaAberta: true });
    await assert.rejects(anonimizarClienteNoBanco(aberta.db, { cervejariaId: 'emp-1', clienteId: 'cli-1' }),
      (e: unknown) => e instanceof ClienteAnonimizarError && e.statusCode === 409 && /comanda aberta/.test(e.message));
    assert.equal(aberta.state.cliente.nome, NOME, 'nada muda quando recusa');

    const pendente = cenario({ contaPendente: true });
    await assert.rejects(anonimizarClienteNoBanco(pendente.db, { cervejariaId: 'emp-1', clienteId: 'cli-1' }),
      (e: unknown) => e instanceof ClienteAnonimizarError && e.statusCode === 409 && /R\$ 8,00 em conta pendente/.test(e.message));

    const outra = cenario();
    await assert.rejects(anonimizarClienteNoBanco(outra.db, { cervejariaId: 'emp-2', clienteId: 'cli-1' }),
      (e: unknown) => e instanceof ClienteAnonimizarError && e.statusCode === 404);

    const sistema = cenario();
    sistema.state.cliente.isSistema = true;
    await assert.rejects(anonimizarClienteNoBanco(sistema.db, { cervejariaId: 'emp-1', clienteId: 'cli-1' }),
      (e: unknown) => e instanceof ClienteAnonimizarError && e.statusCode === 409);
  });

  it('limpeza do JSON: só troca o dado da pessoa; ids, datas e outros nomes ficam (texto livre não é reescrito)', () => {
    const alvo = { clienteId: 'cli-1', nome: NOME, telefone: TELEFONE, email: EMAIL };
    const entrada = {
      id: 'cmr9yis3c0001hvu0pr53z3e5',
      createdAt: '2026-12-06T12:00:00.000Z',
      telefoneFormatado: '(00) 90000-0001',
      operador: { nome: 'Operadora Ficticia' },
      produto: { nome: 'Chope IPA' },
      observacao: `ligar para ${TELEFONE}`,
    };
    const { valor, mudou } = anonimizarJson(entrada, alvo);
    assert.equal(mudou, true);
    assert.deepEqual(valor, { ...entrada, telefoneFormatado: null });
    assert.deepEqual(anonimizarJson({ a: 1 }, alvo), { valor: { a: 1 }, mudou: false });
  });

  it('permissão: só o dono anonimiza (rota usa requireDonoAtual)', () => {
    const route = readFileSync(resolve(fileURLToPath(new URL('.', import.meta.url)), '../routes/clientes.ts'), 'utf8');
    assert.match(route, /app\.post\('\/:id\/anonimizar', \{ preHandler: \[requireDonoAtual\(app\)\] \}/);
  });
});
