import assert from 'node:assert/strict';
import test from 'node:test';
import { createSinglePdv, SinglePdvProvisioningConflictError } from './single-pdv-provisioning.js';

const operationalSettings = {
  tapsEnabled: false,
  inventoryEnabled: false,
  kitchenEnabled: false,
  kitchenItemsChargeAtLaunch: false,
  allowCloseComandaWithPendingKitchenOrders: false,
  whatsappPedidoProntoEnabled: false,
  whatsappPedidoProntoNaCozinha: false,
  quantidadeMesas: null,
};

test('existing PDV blocks a second creation without changing the point or config', async () => {
  const calls: string[] = [];
  const tx = {
    $executeRaw: async () => { calls.push('lock'); },
    pontoVenda: {
      findMany: async () => { calls.push('read'); return [{ id: 'existing' }, { id: 'legacy-second' }]; },
      create: async () => { calls.push('create-point'); throw new Error('must not create'); },
    },
    configuracaoPontoVenda: { create: async () => { calls.push('create-config'); } },
  };
  await assert.rejects(createSinglePdv(tx, { cervejariaId: 'tenant', nome: 'Second', operationalSettings }), (error) => {
    assert(error instanceof SinglePdvProvisioningConflictError);
    assert.equal(error.existingCount, 2);
    assert.equal(error.code, 'PDV_ALREADY_EXISTS');
    return true;
  });
  assert.deepEqual(calls, ['lock', 'read']);
});

test('first PDV creation always writes its operational configuration (TAP-220)', async () => {
  const calls: string[] = [];
  const tx = {
    $executeRaw: async () => { calls.push('lock'); },
    pontoVenda: {
      findMany: async () => { calls.push('read'); return []; },
      create: async ({ data }: any) => { calls.push('create-point'); return { id: 'point-a', ...data }; },
    },
    configuracaoPontoVenda: { create: async ({ data }: any) => { calls.push('create-config'); return data; } },
  };
  const result = await createSinglePdv(tx, { cervejariaId: 'tenant', nome: 'Principal', operationalSettings });
  assert.equal(result.pontoVenda.id, 'point-a');
  assert.equal(result.configuracaoPdv.pontoVendaId, 'point-a');
  assert.deepEqual(calls, ['lock', 'read', 'create-point', 'create-config']);
});
