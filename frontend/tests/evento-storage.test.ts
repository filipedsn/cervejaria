import assert from 'node:assert/strict';
import test from 'node:test';
import { EVENTO_STORAGE_KEY, isFluxoEventoLegado, isModoPdv, limparEventoLegadoNoModoPdv, type EventoStorageContexto } from '../src/lib/evento-storage';

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key: string) => (data.has(key) ? data.get(key)! : null),
    removeItem: (key: string) => { data.delete(key); },
  };
}

const eventoVelho = JSON.stringify({ id: 'evento-velho', status: 'ABERTO', trailerId: 'trailer-1' });
const canonico: EventoStorageContexto = { hasContexto: true, operationMode: 'CAIXA', operationalSettingsSource: 'CANONICAL_PDV' };
const legadoEvento: EventoStorageContexto = { hasContexto: true, operationMode: 'EVENTO', operationalSettingsSource: 'LEGACY' };

test('TAP-217: modo PDV apaga o eventoAtivo velho do aparelho', () => {
  const storage = memoryStorage({ [EVENTO_STORAGE_KEY]: eventoVelho, trailerAtivo: 'trailer-1' });
  assert.equal(limparEventoLegadoNoModoPdv(storage, canonico), true);
  assert.equal(storage.getItem(EVENTO_STORAGE_KEY), null);
  assert.equal(storage.getItem('trailerAtivo'), 'trailer-1', 'só a chave do evento sai');
  assert.equal(limparEventoLegadoNoModoPdv(storage, canonico), false, 'sem chave, nada a apagar');
});

test('TAP-217: modo caixa também é PDV, mesmo com configuração legada', () => {
  const ctx: EventoStorageContexto = { hasContexto: true, operationMode: 'CAIXA', operationalSettingsSource: 'LEGACY' };
  assert.equal(isModoPdv(ctx), true);
  assert.equal(isFluxoEventoLegado(ctx), false);
  const storage = memoryStorage({ [EVENTO_STORAGE_KEY]: eventoVelho });
  assert.equal(limparEventoLegadoNoModoPdv(storage, ctx), true);
});

test('TAP-217: canônico em modo evento também não usa o evento antigo', () => {
  const ctx: EventoStorageContexto = { hasContexto: true, operationMode: 'EVENTO', operationalSettingsSource: 'CANONICAL_PDV' };
  assert.equal(isModoPdv(ctx), true);
  assert.equal(isFluxoEventoLegado(ctx), false);
});

test('TAP-217: empresa no modelo de eventos mantém o evento guardado', () => {
  const storage = memoryStorage({ [EVENTO_STORAGE_KEY]: eventoVelho });
  assert.equal(isModoPdv(legadoEvento), false);
  assert.equal(isFluxoEventoLegado(legadoEvento), true);
  assert.equal(limparEventoLegadoNoModoPdv(storage, legadoEvento), false);
  assert.equal(storage.getItem(EVENTO_STORAGE_KEY), eventoVelho);
});

test('TAP-217: sem contexto (carregando ou com erro) não apaga nada nem libera o evento antigo', () => {
  const semContexto: EventoStorageContexto = { hasContexto: false, operationMode: null, operationalSettingsSource: 'LEGACY' };
  const storage = memoryStorage({ [EVENTO_STORAGE_KEY]: eventoVelho });
  assert.equal(isModoPdv(semContexto), false);
  assert.equal(isFluxoEventoLegado(semContexto), false, 'nada de polling de pedidos de evento sem contexto');
  assert.equal(limparEventoLegadoNoModoPdv(storage, semContexto), false);
  assert.equal(storage.getItem(EVENTO_STORAGE_KEY), eventoVelho);
});
