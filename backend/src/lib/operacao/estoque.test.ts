import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Prisma } from '@prisma/client';
import { baixarEstoqueDoPedido, classificarEstoque, estornarEstoqueDaComanda, estornarEstoqueItemPedido, marcarEsgotados } from './estoque.js';

describe('marcarEsgotados', () => {
  it('marca só o que está sem saldo e não revela quantidade', () => {
    const produtos = [{ id: 'lata' }, { id: 'porcao' }, { id: 'agua' }];
    const saldos = [{ produtoId: 'lata', quantidade: 4 }, { produtoId: 'porcao', quantidade: 0 }];
    assert.deepEqual(marcarEsgotados(produtos, saldos), [{ id: 'lata' }, { id: 'porcao', esgotado: true }, { id: 'agua' }]);
    assert.deepEqual(marcarEsgotados(produtos, []), produtos);
  });
});

describe('classificarEstoque', () => {
  it('mantém normal sem mínimo configurado', () => {
    assert.equal(classificarEstoque(3, null), 'NORMAL');
  });

  it('marca baixo no mínimo sem bloquear o saldo positivo', () => {
    assert.equal(classificarEstoque(3, 3), 'LOW');
  });

  it('marca esgotado independentemente do mínimo', () => {
    assert.equal(classificarEstoque(0, null), 'OUT_OF_STOCK');
    assert.equal(classificarEstoque(0, 3), 'OUT_OF_STOCK');
  });
});

describe('estornarEstoqueItemPedido', () => {
  it('devolve somente o item cancelado e seu opcional ao saldo e ao movimento', async () => {
    const entradas: Array<{ produtoId: string; quantidade: number }> = [];
    const movimentos: Array<{ produtoId: string; quantidade: number; tipo: string }> = [];
    const tx = {
      $executeRaw: async () => 1,
      inventoryBalance: {
        upsert: async () => ({}),
        update: async ({ where, data }: { where: { pontoVendaId_produtoId: { produtoId: string } }; data: { quantidade: { increment: number } } }) => {
          entradas.push({ produtoId: where.pontoVendaId_produtoId.produtoId, quantidade: data.quantidade.increment });
        },
      },
      inventoryMovement: { create: async ({ data }: { data: { produtoId: string; quantidade: number; tipo: string } }) => { movimentos.push(data); } },
      produto: { findFirst: async () => ({ nome: 'Molho', controlaEstoque: true }) },
    } as unknown as Prisma.TransactionClient;

    await estornarEstoqueItemPedido(tx, {
      moduloControlaEstoque: true, cervejariaId: 'empresa', pontoVendaId: 'ponto', pedidoId: 'pedido',
      produtoId: 'boi', nome: 'Boi', quantidade: 2, controlaEstoque: true,
      registradoPorId: 'dono', opcionais: [{ produtoEstoqueId: 'molho', quantidade: 1 }],
    });
    assert.deepEqual(entradas, [
      { produtoId: 'boi', quantidade: 2 },
      { produtoId: 'molho', quantidade: 2 },
    ]);
    assert.deepEqual(movimentos.map(({ produtoId, quantidade, tipo }) => ({ produtoId, quantidade, tipo })), [
      { produtoId: 'boi', quantidade: 2, tipo: 'ESTORNO_VENDA' },
      { produtoId: 'molho', quantidade: 2, tipo: 'ESTORNO_VENDA' },
    ]);
  });
});

describe('estornarEstoqueDaComanda', () => {
  type ItemFalso = { produtoId: string; canceladoEm: Date | null; cancelamentoPendenteEm: Date | null };

  function comandaCom(itens: ItemFalso[]) {
    const devolvidos: Array<{ produtoId: string; quantidade: number }> = [];
    const linhas = itens.map((item) => ({
      ...item,
      comandaId: 'comanda', tapId: null, volumeMl: 0, quantidade: 1,
      produto: { id: item.produtoId, controlaEstoque: true },
      opcionais: [{ quantidade: 1, opcionalCatalogo: { produtoEstoqueId: `molho-${item.produtoId}` } }],
      pedidoCozinha: { id: 'pedido', pontoVendaId: 'ponto' },
    }));
    const tx = {
      $executeRaw: async () => 1,
      itemComanda: {
        // Aplica o filtro recebido como o banco faria: igualdade simples e `{ not }`.
        findMany: async ({ where }: { where: Record<string, unknown> }) => linhas.filter((linha) =>
          Object.entries(where).every(([campo, esperado]) => {
            const valor = (linha as Record<string, unknown>)[campo];
            return esperado && typeof esperado === 'object' && 'not' in esperado ? valor !== esperado.not : valor === esperado;
          })),
      },
      inventoryBalance: { upsert: async () => ({}), update: async () => ({}) },
      inventoryMovement: {
        create: async ({ data }: { data: { produtoId: string; quantidade: number } }) => {
          devolvidos.push({ produtoId: data.produtoId, quantidade: data.quantidade });
        },
      },
      produto: { findFirst: async () => ({ controlaEstoque: true }) },
    } as unknown as Prisma.TransactionClient;
    return { tx, devolvidos };
  }

  const params = { moduloControlaEstoque: true, cervejariaId: 'empresa', comandaId: 'comanda', registradoPorId: 'dono' };

  it('não devolve de novo o item já cancelado nem o que aguarda a cozinha (TAP-235)', async () => {
    const { tx, devolvidos } = comandaCom([
      { produtoId: 'ativo', canceladoEm: null, cancelamentoPendenteEm: null },
      { produtoId: 'cancelado', canceladoEm: new Date(), cancelamentoPendenteEm: null },
      { produtoId: 'aguardando', canceladoEm: null, cancelamentoPendenteEm: new Date() },
    ]);
    await estornarEstoqueDaComanda(tx, params);
    assert.deepEqual(devolvidos, [
      { produtoId: 'ativo', quantidade: 1 },
      { produtoId: 'molho-ativo', quantidade: 1 },
    ]);
  });

  it('devolve todos os itens quando nenhum foi cancelado antes', async () => {
    const { tx, devolvidos } = comandaCom([
      { produtoId: 'boi', canceladoEm: null, cancelamentoPendenteEm: null },
      { produtoId: 'queijo', canceladoEm: null, cancelamentoPendenteEm: null },
    ]);
    await estornarEstoqueDaComanda(tx, params);
    assert.deepEqual(devolvidos.map((d) => d.produtoId), ['boi', 'molho-boi', 'queijo', 'molho-queijo']);
  });
});

describe('baixarEstoqueDoPedido', () => {
  it('mantém a venda sem movimentar saldo quando o módulo está desligado', async () => {
    let chamadasAoBanco = 0;
    const tx = new Proxy(
      {},
      {
        get: () => {
          chamadasAoBanco += 1;
          throw new Error('estoque não deveria ser acessado');
        },
      },
    ) as Prisma.TransactionClient;

    await baixarEstoqueDoPedido(tx, {
      moduloControlaEstoque: false,
      cervejariaId: 'tenant-a',
      pontoVendaId: 'ponto-a',
      pedidoId: 'pedido-a',
      registradoPorId: 'user-a',
      itens: [],
    });
    assert.equal(chamadasAoBanco, 0);
  });
});
