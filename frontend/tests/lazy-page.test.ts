import assert from 'node:assert/strict';
import test from 'node:test';
import { CHUNK_RELOAD_WINDOW_MS, shouldReloadAfterChunkError } from '../src/lib/lazy-page.ts';

test('chunk antigo depois de uma publicação: recarrega na primeira falha', () => {
  assert.equal(shouldReloadAfterChunkError(null, 1_000_000), true);
  assert.equal(shouldReloadAfterChunkError(Number.NaN, 1_000_000), true);
});

test('não entra em laço: uma segunda falha logo depois do reload mostra o erro', () => {
  const now = 1_000_000;
  assert.equal(shouldReloadAfterChunkError(now - 1_000, now), false);
  assert.equal(shouldReloadAfterChunkError(now - CHUNK_RELOAD_WINDOW_MS, now), false);
});

test('falha bem depois do último reload volta a recarregar', () => {
  const now = 1_000_000;
  assert.equal(shouldReloadAfterChunkError(now - CHUNK_RELOAD_WINDOW_MS - 1, now), true);
});
