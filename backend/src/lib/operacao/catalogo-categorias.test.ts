import assert from 'node:assert/strict';
import test from 'node:test';
import { categoriaPdvInputSchema, normalizarNomeCategoria } from './catalogo-categorias.js';

test('normaliza a chave de categoria sem reescrever o nome apresentado', () => {
  assert.equal(normalizarNomeCategoria('  Porções   especiais '), 'porcoes especiais');
  assert.equal(categoriaPdvInputSchema.parse({ nome: '  Porções  ', gamificada: true }).nome, 'Porções');
});
