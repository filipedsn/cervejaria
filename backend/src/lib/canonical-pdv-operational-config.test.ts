import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CanonicalPdvConfigurationError,
  readCanonicalPdvOperationalSettings,
  resolveCanonicalPdvOperationalSettings,
} from './canonical-pdv-operational-config.js';

const settings = {
  tapsEnabled: false,
  inventoryEnabled: true,
  kitchenEnabled: false,
  kitchenItemsChargeAtLaunch: false,
  allowCloseComandaWithPendingKitchenOrders: false,
  barEnabled: false,
  barItemsChargeAtLaunch: false,
  allowCloseComandaWithPendingBarOrders: false,
  agendaEnabled: true,
  whatsappPedidoProntoEnabled: false,
  whatsappPedidoProntoNaCozinha: false,
  whatsappPedidoProntoNoBar: false,
  quantidadeMesas: 6,
};
const point = (overrides: Record<string, unknown> = {}) => ({
  id: 'point-a', cervejariaId: 'tenant-a', ativo: true,
  configuracaoPdv: { ...settings, cervejariaId: 'tenant-a', pontoVendaId: 'point-a' },
  ...overrides,
});

test('a configuração do PDV é sempre lida, sem flag de ativação (TAP-220)', async () => {
  const db = { pontoVenda: { findMany: async () => [point()] } } as any;
  assert.deepEqual(await readCanonicalPdvOperationalSettings('tenant-a', db), {
    ...settings, source: 'CANONICAL_PDV', pointId: 'point-a',
  });
  const semPdv = { pontoVenda: { findMany: async () => [] } } as any;
  await assert.rejects(readCanonicalPdvOperationalSettings('tenant-a', semPdv), (error) => error instanceof CanonicalPdvConfigurationError && error.code === 'CANONICAL_PDV_MISSING');
});

test('canonical configuration resolves exactly one active tenant-owned point and rejects missing or ambiguous authority', () => {
  assert.deepEqual(resolveCanonicalPdvOperationalSettings('tenant-a', [point() as any]), {
    ...settings, source: 'CANONICAL_PDV', pointId: 'point-a',
  });
  const cases = [
    { points: [], code: 'CANONICAL_PDV_MISSING' },
    { points: [point(), point({ id: 'point-b', configuracaoPdv: null })], code: 'CANONICAL_PDV_AMBIGUOUS' },
    { points: [point({ configuracaoPdv: null })], code: 'CANONICAL_PDV_CONFIGURATION_MISSING' },
    { points: [point({ ativo: false })], code: 'CANONICAL_PDV_INACTIVE' },
    { points: [point({ cervejariaId: 'tenant-b' })], code: 'CANONICAL_PDV_TENANT_MISMATCH' },
    { points: [point({ configuracaoPdv: { ...settings, cervejariaId: 'tenant-b', pontoVendaId: 'point-a' } })], code: 'CANONICAL_PDV_CONFIGURATION_MISMATCH' },
  ];
  for (const scenario of cases) {
    assert.throws(() => resolveCanonicalPdvOperationalSettings('tenant-a', scenario.points as any), (error) => error instanceof CanonicalPdvConfigurationError && error.code === scenario.code);
  }
});
