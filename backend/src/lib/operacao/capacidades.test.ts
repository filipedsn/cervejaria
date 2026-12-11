import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Prisma } from '@prisma/client';
import {
  atualizarCapacidadesOperacao,
  CozinhaComPedidosAtivosError,
  ConfirmacaoEstoqueObrigatoriaError,
  updateCapacidadesOperacaoSchema,
} from './capacidades.js';

// TAP-220: as capacidades vivem só na configuração do PDV único.
function criarCenario(
  overrides: { kitchenEnabled?: boolean; inventoryEnabled?: boolean } = {},
  options: { pedidoAtivo?: boolean } = {},
) {
  let settings = {
    tapsEnabled: false,
    inventoryEnabled: false,
    kitchenEnabled: false,
    kitchenItemsChargeAtLaunch: false,
    allowCloseComandaWithPendingKitchenOrders: false,
    barEnabled: false,
    barItemsChargeAtLaunch: false,
    allowCloseComandaWithPendingBarOrders: false,
    agendaEnabled: false,
    whatsappPedidoProntoEnabled: false,
    whatsappPedidoProntoNaCozinha: false,
    whatsappPedidoProntoNoBar: false,
    quantidadeMesas: 0,
    ...overrides,
  };
  const auditorias: unknown[] = [];
  const escritas: Record<string, unknown>[] = [];
  let consultaPedido: unknown;
  const tx = {
    pontoVenda: {
      findMany: async () => [{
        id: 'ponto-a', cervejariaId: 'tenant-a', ativo: true,
        configuracaoPdv: { ...settings, cervejariaId: 'tenant-a', pontoVendaId: 'ponto-a' },
      }],
    },
    configuracaoPontoVenda: {
      update: async ({ data }: { data: Record<string, unknown> }) => {
        escritas.push(data);
        settings = { ...settings, ...data };
        return { ...settings, cervejariaId: 'tenant-a', pontoVendaId: 'ponto-a' };
      },
    },
    configuracaoOperacional: {
      findUnique: async () => ({ setupCompletedAt: null }),
    },
    pedidoOperacao: {
      findFirst: async (args: unknown) => {
        consultaPedido = args;
        return options.pedidoAtivo ? { id: 'pedido-ativo' } : null;
      },
    },
    comanda: { findMany: async () => [] },
    transacaoLog: { create: async (args: unknown) => { auditorias.push(args); return args; } },
  } as unknown as Prisma.TransactionClient;

  return { tx, auditorias, escritas, consultaPedido: () => consultaPedido, settings: () => settings };
}

const ator = {
  cervejariaId: 'tenant-a',
  usuarioId: 'user-a',
  papel: 'DONO' as const,
  origem: 'DONO' as const,
};

describe('atualizarCapacidadesOperacao', () => {
  it('rejeita cervejariaId arbitrário no payload do DONO', () => {
    assert.throws(() =>
      updateCapacidadesOperacaoSchema.parse({
        cervejariaId: 'tenant-b',
        temCozinha: true,
      }),
    );
  });

  it('ativa a cozinha na configuração do PDV e registra a auditoria', async () => {
    const cenario = criarCenario();
    const result = await atualizarCapacidadesOperacao(cenario.tx, { ...ator, temCozinha: true });

    assert.equal(result.temCozinha, true);
    assert.equal(result.configurationSource, 'CANONICAL_PDV');
    assert.equal(result.pontoVendaId, 'ponto-a');
    assert.deepEqual(cenario.escritas, [{ kitchenEnabled: true }]);
    assert.equal(cenario.consultaPedido(), undefined);
    assert.equal(cenario.auditorias.length, 1);
  });

  it('bloqueia desativar a cozinha com pedido em andamento', async () => {
    const cenario = criarCenario({ kitchenEnabled: true }, { pedidoAtivo: true });
    await assert.rejects(
      atualizarCapacidadesOperacao(cenario.tx, { ...ator, temCozinha: false }),
      CozinhaComPedidosAtivosError,
    );
    assert.equal(cenario.settings().kitchenEnabled, true);
    assert.equal(cenario.escritas.length, 0);
  });

  it('exige confirmação explícita para mudar o estoque', async () => {
    const cenario = criarCenario({ inventoryEnabled: true });
    await assert.rejects(
      atualizarCapacidadesOperacao(cenario.tx, { ...ator, controlaEstoque: false }),
      ConfirmacaoEstoqueObrigatoriaError,
    );
    const result = await atualizarCapacidadesOperacao(cenario.tx, {
      ...ator,
      controlaEstoque: false,
      confirmacaoEstoque: true,
    });
    assert.equal(result.controlaEstoque, false);
  });
});
