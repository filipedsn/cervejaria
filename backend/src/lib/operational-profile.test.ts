import assert from 'node:assert/strict';
import test from 'node:test';
import type { CanonicalPdvOperationalSettings } from './canonical-pdv-operational-config.js';
import {
  deriveOperationalProfile,
  getOperationalProfile,
  shouldExposeEstablishmentSurface,
  type OperationalProfileFacts,
} from './operational-profile.js';

test('explicit cash mode exposes setup without a POS; legacy data alone does not', () => {
  assert.equal(shouldExposeEstablishmentSurface({ cashMode: false, cashRegister: false, inventory: false, kitchen: false }), false);
  assert.equal(shouldExposeEstablishmentSurface({ cashMode: true, cashRegister: false, inventory: false, kitchen: false }), true);
  assert.equal(shouldExposeEstablishmentSurface({ cashMode: false, cashRegister: true, inventory: false, kitchen: false }), true);
  assert.equal(shouldExposeEstablishmentSurface({ cashMode: false, cashRegister: false, inventory: true, kitchen: false }), true);
  assert.equal(shouldExposeEstablishmentSurface({ cashMode: false, cashRegister: false, inventory: false, kitchen: true }), true);
});

function settings(overrides: Partial<CanonicalPdvOperationalSettings> = {}): CanonicalPdvOperationalSettings {
  return {
    source: 'CANONICAL_PDV', pointId: 'point-a', tapsEnabled: false, inventoryEnabled: false,
    kitchenEnabled: false, kitchenItemsChargeAtLaunch: false,
    allowCloseComandaWithPendingKitchenOrders: false, barEnabled: false, barItemsChargeAtLaunch: false,
    allowCloseComandaWithPendingBarOrders: false, agendaEnabled: true, whatsappPedidoProntoEnabled: false,
    whatsappPedidoProntoNaCozinha: false, whatsappPedidoProntoNoBar: false, quantidadeMesas: 6,
    ...overrides,
  };
}

function facts(overrides: Partial<OperationalProfileFacts> = {}): OperationalProfileFacts {
  return {
    tenantId: 'tenant-a',
    canonicalPdvSettings: settings(),
    activeTrailers: 0,
    activePointsOfSale: 1,
    activeTaps: 0,
    plannedOperationCount: 0,
    openPlannedOperationCount: 0,
    openCashRegisterCount: 0,
    ...overrides,
  };
}

test('the PDV configuration is the only source of the profile (TAP-220)', () => {
  const profile = deriveOperationalProfile(facts({
    activeTrailers: 1,
    activeTaps: 4,
    plannedOperationCount: 4,
    openPlannedOperationCount: 1,
  }));

  assert.equal(profile.operationMode, 'CAIXA');
  assert.deepEqual(profile.capabilities, {
    cashRegister: true, inventory: false, kitchen: false, bar: false, agenda: true, taps: false, cashMode: true, plannedOperations: false,
  });
  assert.deepEqual(profile.effectiveSettings, {
    source: 'CANONICAL_PDV', pointId: 'point-a', tapsEnabled: false, inventoryEnabled: false,
    kitchenEnabled: false, kitchenItemsChargeAtLaunch: false,
    allowCloseComandaWithPendingKitchenOrders: false, barEnabled: false, barItemsChargeAtLaunch: false,
    allowCloseComandaWithPendingBarOrders: false, agendaEnabled: true, whatsappPedidoProntoEnabled: false,
    whatsappPedidoProntoNaCozinha: false, whatsappPedidoProntoNoBar: false, quantidadeMesas: 6,
  });
  assert.deepEqual(profile.legacy, { compatibilityOnly: true, operacaoEnabled: false, exclusivo: null });
  assert.equal(profile.operations.planned, 4, 'agenda remains visible as context but does not switch engines');
  assert.equal(profile.operationalUnits.trailers, 1);
});

test('each capability follows its own PDV setting', () => {
  const profile = deriveOperationalProfile(facts({
    canonicalPdvSettings: settings({ tapsEnabled: true, inventoryEnabled: true, kitchenEnabled: true, barEnabled: true }),
  }));
  assert.deepEqual(
    [profile.capabilities.taps, profile.capabilities.inventory, profile.capabilities.kitchen, profile.capabilities.bar],
    [true, true, true, true],
  );
});

test('canonical null table count becomes zero', () => {
  const profile = deriveOperationalProfile(facts({ canonicalPdvSettings: settings({ quantidadeMesas: null }) }));
  assert.equal(profile.effectiveSettings.quantidadeMesas, 0);
});

test('TAP-182: canonical agendaEnabled false turns off the Agenda capability', () => {
  const profile = deriveOperationalProfile(facts({ canonicalPdvSettings: settings({ agendaEnabled: false }) }));
  assert.equal(profile.capabilities.agenda, false);
  assert.equal(profile.effectiveSettings.agendaEnabled, false);
});

test('reader is tenant-scoped and read-only', async () => {
  const records = new Map<string, OperationalProfileFacts>([
    ['tenant-a', facts({ tenantId: 'tenant-a', activeTrailers: 1, activePointsOfSale: 0 })],
    ['tenant-b', facts({ tenantId: 'tenant-b', canonicalPdvSettings: settings({ pointId: 'point-b', tapsEnabled: true }) })],
  ]);
  const reads: string[] = [];
  const profile = await getOperationalProfile('tenant-a', async (tenantId) => {
    reads.push(tenantId);
    return records.get(tenantId) ?? null;
  });

  assert.deepEqual(reads, ['tenant-a']);
  assert.equal(profile?.operationalUnits.trailers, 1);
  assert.equal(profile?.operationalUnits.pointsOfSale, 0);
  assert.equal(profile?.capabilities.cashMode, true);
  assert.equal(profile?.capabilities.plannedOperations, false);
  assert.equal(profile?.capabilities.taps, false);
  assert.equal(profile?.effectiveSettings.pointId, 'point-a');
});

test('missing tenant returns null without a fallback profile', async () => {
  const profile = await getOperationalProfile('missing', async () => null);
  assert.equal(profile, null);
});
