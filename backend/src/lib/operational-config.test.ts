import assert from 'node:assert/strict';
import test from 'node:test';
import {
  BarComPedidosAtivosError,
  CozinhaComPedidosAtivosError,
  ConfirmacaoEstoqueObrigatoriaError,
} from './operacao/capacidades.js';
import {
  CanonicalPdvModeChangeUnsupportedError,
  PendingBarCloseDependencyError,
  PendingKitchenCloseDependencyError,
  readOperationalConfig,
  updateOperationalConfigSchema,
  updateOperationalConfig,
} from './operational-config.js';

const canonicalSettings = () => ({
  tapsEnabled: true,
  inventoryEnabled: true,
  kitchenEnabled: true,
  kitchenItemsChargeAtLaunch: true,
  allowCloseComandaWithPendingKitchenOrders: true,
  barEnabled: false,
  barItemsChargeAtLaunch: false,
  allowCloseComandaWithPendingBarOrders: false,
  agendaEnabled: true,
  whatsappPedidoProntoEnabled: true,
  whatsappPedidoProntoNaCozinha: true,
  whatsappPedidoProntoNoBar: false,
  quantidadeMesas: 6,
});

function canonicalDatabase(options: { activeOrder?: boolean; settings?: Partial<ReturnType<typeof canonicalSettings>> } = {}) {
  let settings = { ...canonicalSettings(), ...options.settings };
  const legacy = { cervejariaId: 'tenant-a', plannedOperationsEnabled: true, tapsEnabled: false, inventoryEnabled: false, kitchenEnabled: false, kitchenItemsChargeAtLaunch: false };
  const canonicalWrites: unknown[] = [];
  const legacyWrites: unknown[] = [];
  const audits: unknown[] = [];
  const legacyReadSelects: unknown[] = [];
  const stationQueries: unknown[] = [];
  const comandaQueries: unknown[] = [];
  const db = {
    pontoVenda: {
      findMany: async () => [{
        id: 'point-a', cervejariaId: 'tenant-a', ativo: true,
        configuracaoPdv: { ...settings, cervejariaId: 'tenant-a', pontoVendaId: 'point-a' },
      }],
    },
    configuracaoPontoVenda: {
      update: async ({ data }: { data: Record<string, unknown> }) => {
        canonicalWrites.push(data);
        settings = { ...settings, ...data };
        return { ...settings, cervejariaId: 'tenant-a', pontoVendaId: 'point-a' };
      },
    },
    configuracaoOperacional: {
      findUnique: async ({ select }: { select?: unknown }) => {
        legacyReadSelects.push(select ?? null);
        return select ? { setupCompletedAt: null } : legacy;
      },
      upsert: async (args: unknown) => { legacyWrites.push(args); return legacy; },
      update: async (args: unknown) => { legacyWrites.push(args); return { setupCompletedAt: new Date() }; },
    },
    pedidoOperacao: { findFirst: async (query: unknown) => { stationQueries.push(query); return options.activeOrder ? { id: 'active-order' } : null; } },
    comanda: { findMany: async (query: unknown) => { comandaQueries.push(query); return []; } },
    transacaoLog: { create: async (args: unknown) => { audits.push(args); return args; } },
  };
  return { db, canonicalWrites, legacyWrites, audits, legacyReadSelects, stationQueries, comandaQueries, settings: () => settings };
}

test('canonical read and update use the validated PDV record, preserve false and zero, and do not synchronize legacy flags', async () => {
  const fixture = canonicalDatabase();
  const effective = await readOperationalConfig('tenant-a', fixture.db as any);
  assert.deepEqual([
    (effective as any)?.configurationSource,
    (effective as any)?.plannedOperationsEnabled,
    (effective as any)?.inventoryEnabled,
    (effective as any)?.kitchenEnabled,
    (effective as any)?.quantidadeMesas,
  ], ['CANONICAL_PDV', false, true, true, 6]);
  assert.deepEqual(fixture.legacyReadSelects, [{ setupCompletedAt: true }], 'only out-of-scope setup metadata is read from the legacy row');

  await updateOperationalConfig(fixture.db as any, 'tenant-a', {
    tapsEnabled: false, inventoryEnabled: false, kitchenEnabled: false, quantidadeMesas: 0, confirmacaoEstoque: true,
  }, { userId: 'owner-a', role: 'DONO' });
  assert.deepEqual(fixture.canonicalWrites, [{ tapsEnabled: false, inventoryEnabled: false, kitchenEnabled: false, quantidadeMesas: 0 }]);
  assert.equal(fixture.legacyWrites.length, 0, 'no legacy operational write is made');
  assert.deepEqual([
    fixture.settings().tapsEnabled, fixture.settings().inventoryEnabled,
    fixture.settings().kitchenEnabled, fixture.settings().quantidadeMesas,
  ], [false, false, false, 0]);
  assert.equal(fixture.audits.length, 1, 'persistent audit uses the same transaction client');
});

test('canonical mode rejects EVENTO explicitly and refuses unsafe changes before writing', async () => {
  const fixture = canonicalDatabase();
  await assert.rejects(
    updateOperationalConfig(fixture.db as any, 'tenant-a', { operationMode: 'EVENTO' }),
    CanonicalPdvModeChangeUnsupportedError,
  );
  await assert.rejects(
    updateOperationalConfig(fixture.db as any, 'tenant-a', { inventoryEnabled: false }),
    ConfirmacaoEstoqueObrigatoriaError,
  );
  await assert.rejects(
    updateOperationalConfig(fixture.db as any, 'tenant-a', { kitchenItemsChargeAtLaunch: false, allowCloseComandaWithPendingKitchenOrders: true }),
    PendingKitchenCloseDependencyError,
  );
  const activeKitchen = canonicalDatabase({ activeOrder: true });
  await assert.rejects(
    updateOperationalConfig(activeKitchen.db as any, 'tenant-a', { kitchenEnabled: false }),
    CozinhaComPedidosAtivosError,
  );
  assert.equal(fixture.canonicalWrites.length + fixture.legacyWrites.length + fixture.audits.length, 0);
  assert.equal(activeKitchen.canonicalWrites.length, 0);
});

test('accepts setup without mode and writes capabilities to the PDV and completion to the company row', async () => {
  const input = {
    tapsEnabled: true,
    inventoryEnabled: false,
    kitchenEnabled: false,
    confirmacaoEstoque: true as const,
    completeInitialSetup: true,
  };
  assert.deepEqual(updateOperationalConfigSchema.parse(input), input);
  const fixture = canonicalDatabase();
  await updateOperationalConfig(fixture.db as any, 'tenant-a', input);
  assert.equal(fixture.legacyWrites.length, 1, 'only setup completion metadata is written to the company setup row');
  assert.equal(fixture.canonicalWrites.length, 1, 'canonical capabilities are saved against the validated PDV');
});

test('does not turn off the bar with active bar orders and only checks bar items', async () => {
  const fixture = canonicalDatabase({ activeOrder: true, settings: { barEnabled: true } });
  await assert.rejects(
    updateOperationalConfig(fixture.db as any, 'tenant-a', { barEnabled: false }),
    BarComPedidosAtivosError,
  );
  assert.equal((fixture.stationQueries[0] as any).where.itensComanda.some.estacaoPreparo, 'BAR');
  assert.equal(fixture.canonicalWrites.length, 0);
});

test('bar close-with-pending requires charging bar items at launch, independently of the kitchen', async () => {
  const blocked = canonicalDatabase();
  await assert.rejects(
    updateOperationalConfig(blocked.db as any, 'tenant-a', { allowCloseComandaWithPendingBarOrders: true }),
    PendingBarCloseDependencyError,
  );
  const enabled = canonicalDatabase({ settings: { barItemsChargeAtLaunch: true } });
  await updateOperationalConfig(enabled.db as any, 'tenant-a', { barEnabled: true, allowCloseComandaWithPendingBarOrders: true, whatsappPedidoProntoNoBar: true });
  assert.deepEqual(enabled.canonicalWrites, [{ barEnabled: true, allowCloseComandaWithPendingBarOrders: true, whatsappPedidoProntoNoBar: true }]);
});

test('a charge-at-launch change recalculates only the open PDV commands (TAP-220)', async () => {
  const fixture = canonicalDatabase();
  await updateOperationalConfig(fixture.db as any, 'tenant-a', { kitchenItemsChargeAtLaunch: false });
  assert.deepEqual((fixture.comandaQueries[0] as any).where, { status: 'ABERTA', origem: 'CAIXA', pontoVenda: { cervejariaId: 'tenant-a' } });
});
