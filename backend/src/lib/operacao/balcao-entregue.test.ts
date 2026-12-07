import assert from 'node:assert/strict';
import test from 'node:test';
import { criarPedidos, origemPedido } from './venda.js';

type ItemCriado = Record<string, unknown>;

function txFalso() {
  const itensCriados: ItemCriado[] = [];
  let pedidoSeq = 0;
  const criadoEm = new Date('2026-12-06T23:30:00.000Z');
  const tx = {
    $executeRaw: async () => 0,
    pedidoOperacao: {
      findFirst: async () => null,
      create: async ({ data }: { data: Record<string, unknown> }) => ({ id: `pedido-${++pedidoSeq}`, createdAt: criadoEm, ...data }),
      findUniqueOrThrow: async ({ where }: { where: { id: string } }) => ({
        id: where.id,
        itensComanda: itensCriados.filter((item) => item.pedidoCozinhaId === where.id),
      }),
    },
    itemComanda: {
      create: async ({ data }: { data: ItemCriado }) => {
        const criado = { id: `item-${itensCriados.length + 1}`, ...data };
        itensCriados.push(criado);
        return criado;
      },
    },
    itemComandaOpcional: { createMany: async () => ({ count: 0 }) },
    pedidoOperacaoStatusHistorico: { create: async () => ({}) },
  };
  return { tx, itensCriados, criadoEm };
}

function item(nome: string, exigePreparo: boolean, estacaoPreparo: 'COZINHA' | 'BAR' | null = null) {
  return {
    produtoId: `produto-${nome}`,
    nome,
    quantidade: 1,
    precoUnit: 10,
    exigePreparo,
    estacaoPreparo,
    opcionais: [],
    prepararEmPedidoSeparado: false,
  };
}

const base = {
  cervejariaId: 'empresa',
  comandaId: 'comanda',
  pontoVendaId: 'ponto',
  dia: new Date('2026-12-06T00:00:00.000Z'),
  criadoPorId: 'atendente',
  temCozinha: true,
  temBar: true,
};

test('item de balcão lançado pelo atendente já nasce entregue; item de preparo não', async () => {
  const { tx, itensCriados, criadoEm } = txFalso();
  await criarPedidos(tx as never, {
    ...base,
    balcaoEntregueNoLancamento: true,
    itens: [item('Latão', false), item('Porção', true, 'COZINHA'), item('Drink', true, 'BAR')] as never,
  });

  const porNome = new Map(itensCriados.map((criado) => [criado.nome, criado]));
  assert.deepEqual(porNome.get('Latão')?.balcaoAtendidoEm, criadoEm);
  assert.equal(porNome.get('Latão')?.exigePreparo, false);
  assert.equal(porNome.get('Porção')?.balcaoAtendidoEm, undefined);
  assert.equal(porNome.get('Drink')?.balcaoAtendidoEm, undefined);
});

test('estação desligada: o item vira balcão e, lançado pelo atendente, já nasce entregue', async () => {
  const { tx, itensCriados, criadoEm } = txFalso();
  await criarPedidos(tx as never, {
    ...base,
    temBar: false,
    balcaoEntregueNoLancamento: true,
    itens: [item('Drink', true, 'BAR')] as never,
  });
  assert.equal(itensCriados[0]?.exigePreparo, false);
  assert.deepEqual(itensCriados[0]?.balcaoAtendidoEm, criadoEm);
});

test('pedido do portal não marca o balcão como entregue (a equipe confirma Servir)', async () => {
  const { tx, itensCriados } = txFalso();
  await criarPedidos(tx as never, {
    ...base,
    criadoPorId: 'PORTAL:cliente',
    itens: [item('Latão', false)] as never,
  });
  assert.equal(itensCriados[0]?.balcaoAtendidoEm, undefined);
});

test('pedido feito no portal é identificado pela origem; o da equipe não', () => {
  assert.equal(origemPedido('PORTAL:cliente-1'), 'PORTAL');
  assert.equal(origemPedido('usuario-1'), 'EQUIPE');
  assert.equal(origemPedido(null), 'EQUIPE');
});
