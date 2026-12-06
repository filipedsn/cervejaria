import assert from 'node:assert/strict';
import test from 'node:test';
import type { CanonicalPdvOperationalSettings } from '../canonical-pdv-operational-config.js';
import { deriveOperationalProfile, type OperationalProfileFacts } from '../operational-profile.js';
import { hasCatalogAccess, hasComplementaryAccess, hasDirectSalesAccess, hasInventoryAccess, hasKitchenAccess } from './modulo.js';

function facts(overrides: Partial<CanonicalPdvOperationalSettings> = {}): OperationalProfileFacts {
  return {
    tenantId: 'tenant-a',
    canonicalPdvSettings: {
      source: 'CANONICAL_PDV', pointId: 'point-a', tapsEnabled: false, inventoryEnabled: false,
      kitchenEnabled: false, kitchenItemsChargeAtLaunch: false,
      allowCloseComandaWithPendingKitchenOrders: false, barEnabled: false, barItemsChargeAtLaunch: false,
      allowCloseComandaWithPendingBarOrders: false, agendaEnabled: true, whatsappPedidoProntoEnabled: false,
      whatsappPedidoProntoNaCozinha: false, whatsappPedidoProntoNoBar: false, quantidadeMesas: 0,
      ...overrides,
    },
    activeTrailers: 0,
    activePointsOfSale: 1,
    activeTaps: 0,
    plannedOperationCount: 0,
    openPlannedOperationCount: 0,
    openCashRegisterCount: 0,
  };
}

test('direct-sales guard allows the PDV único and refuses a missing profile', () => {
  assert.equal(hasDirectSalesAccess(deriveOperationalProfile(facts())), true);
  assert.equal(hasDirectSalesAccess(null), false);
});

test('kitchen context derives its global decision from the operational profile', () => {
  assert.equal(hasKitchenAccess(deriveOperationalProfile(facts({ kitchenEnabled: true }))), true);
  assert.equal(hasKitchenAccess(deriveOperationalProfile(facts({ kitchenEnabled: false }))), false);
});

test('inventory context derives its global decision from the operational profile', () => {
  assert.equal(hasInventoryAccess(deriveOperationalProfile(facts({ inventoryEnabled: true }))), true);
  assert.equal(hasInventoryAccess(deriveOperationalProfile(facts({ inventoryEnabled: false }))), false);
});

test('catalog and complementary access require a tenant profile', () => {
  const profile = deriveOperationalProfile(facts());
  assert.equal(profile.operationMode, 'CAIXA');
  assert.equal(hasCatalogAccess(profile), true);
  assert.equal(hasComplementaryAccess(profile), true);
  assert.equal(hasCatalogAccess(null), false);
});
