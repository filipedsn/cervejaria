import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';

const publicDir = new URL('../public/', import.meta.url);
const manifest = JSON.parse(readFileSync(new URL('portal.webmanifest', publicDir), 'utf8')) as Record<string, unknown> & {
  icons: Array<{ src: string; sizes: string }>;
};

test('manifest do portal não fixa endereço: o ícone abre o ponto de venda de onde foi instalado', () => {
  // Sem start_url, o navegador usa o endereço da página. Um valor fixo aqui levaria todo cliente ao mesmo lugar.
  for (const campo of ['start_url', 'id', 'scope']) assert.equal(campo in manifest, false, campo);
});

test('manifest do portal pode ser instalado como app', () => {
  assert.equal(manifest.display, 'standalone');
  assert.ok(manifest.name);
  for (const tamanho of ['192x192', '512x512']) {
    const icone = manifest.icons.find((item) => item.sizes === tamanho);
    assert.ok(icone, tamanho);
    assert.ok(icone.src.startsWith('/'), 'o caminho do ícone não pode depender da página');
    assert.ok(existsSync(new URL(icone.src.slice(1), publicDir)), icone.src);
  }
});
