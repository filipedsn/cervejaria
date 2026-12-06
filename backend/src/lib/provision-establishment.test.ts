import assert from 'node:assert/strict';
import test from 'node:test';
import { adaptLegacyProvisioning, provisionEstablishment } from './provision-establishment.js';

function tx() {
  const calls: string[] = [];
  let pointSequence = 0;
  const client: any = {
    calls,
    cervejaria: { create: async ({ data }: any) => { calls.push('tenant'); return { id: 'tenant', ...data }; } },
    usuario: { create: async ({ data }: any) => { calls.push('owner'); return { id: 'owner', ...data }; } },
    configuracaoOperacional: { create: async ({ data }: any) => { calls.push('enablement'); return data; } },
    configuracaoOperacao: { create: async ({ data }: any) => { calls.push('legacy'); return data; } },
    $executeRaw: async () => { calls.push('tenant-lock'); },
    pontoVenda: {
      findMany: async () => { calls.push('check-pdv'); return []; },
      create: async ({ data }: any) => { calls.push('pdv'); return { id: `point-${++pointSequence}`, ...data }; },
    },
    configuracaoPontoVenda: { create: async ({ data }: any) => { calls.push('pdv-config'); return data; } },
  };
  return client;
}

const settings = { plannedOperations: true, taps: true, inventory: true, kitchen: true };
const input = { nome: 'Novo', slug: 'novo', dono: { nome: 'Dono', email: 'dono@x.test', senhaHash: 'hash' } };

test('canonical provisioning atomically materializes one Por Caixa PDV and its configuration while preserving legacy metadata', async () => {
  const db = tx();
  const result = await provisionEstablishment(db, { ...input, enablements: settings });
  assert.deepEqual(db.calls, ['tenant', 'owner', 'enablement', 'tenant-lock', 'check-pdv', 'pdv', 'pdv-config']);
  assert.equal(result.pontoVenda.nome, 'Principal');
  assert.deepEqual({ taps: result.configuracaoPdv.tapsEnabled, inventory: result.configuracaoPdv.inventoryEnabled, kitchen: result.configuracaoPdv.kitchenEnabled }, { taps: true, inventory: true, kitchen: true });
  assert.equal(result.configuracaoOperacional.plannedOperationsEnabled, true, 'explicit legacy selector remains metadata and does not override canonical Por Caixa profile');
});

test('canonical defaults remain disabled/null and setup waits for owner first access', async () => {
  const db = tx();
  const result = await provisionEstablishment(db, input);
  assert.deepEqual(db.calls, ['tenant', 'owner', 'enablement', 'tenant-lock', 'check-pdv', 'pdv', 'pdv-config']);
  assert.equal(result.configuracaoOperacional.setupCompletedAt, null);
  assert.equal('plannedOperationsEnabled' in result.configuracaoOperacional, false);
  assert.equal(result.configuracaoPdv.tapsEnabled, false);
  assert.equal(result.configuracaoPdv.inventoryEnabled, false);
  assert.equal(result.configuracaoPdv.kitchenEnabled, false);
  assert.equal(result.configuracaoPdv.quantidadeMesas, null);
});

test('multipart adapter keeps the PDV configuration and the ConfiguracaoOperacao projection, without Trailer (TAP-220)', async () => {
  const adapted = adaptLegacyProvisioning({ cervejariaNome: 'Legado', donoNome: 'Dono', donoEmail: 'd@x.test', senhaHash: 'hash', moduloCervejaria: true, moduloOperacao: true, operacaoControlaEstoque: true, operacaoTemCozinha: false }, 'legado');
  assert.deepEqual(adapted.input.enablements, { plannedOperations: true, taps: true, inventory: true, kitchen: false });
  assert.deepEqual(adapted.resources, { legacyProjection: true, legacyExclusivo: false });
  const db = tx();
  const result = await provisionEstablishment(db, adapted.input, adapted.resources);
  assert.deepEqual(db.calls, ['tenant', 'owner', 'enablement', 'tenant-lock', 'check-pdv', 'pdv', 'pdv-config', 'legacy']);
  assert.equal('trailers' in result.cervejaria, false);
  assert.equal(result.pontoVenda.id, 'point-1');
  assert.equal(result.configuracaoPdv.inventoryEnabled, true);
});
