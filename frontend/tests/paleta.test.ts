import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { THEME_COLORS } from '../src/lib/app-theme';

const SRC = path.resolve(import.meta.dirname, '../src');
const css = readFileSync(path.join(SRC, 'paleta.css'), 'utf8');

/** Lê as cores de um dos dois blocos de paleta.css (o primeiro de cada seletor). */
function cores(escuro: boolean) {
  const inicio = css.indexOf(escuro ? ':root[data-theme="dark"]:not(' : ':root:not(');
  const bloco = css.slice(css.indexOf('{', inicio) + 1, css.indexOf('}', inicio));
  return Object.fromEntries([...bloco.matchAll(/--color-([\w-]+):\s*(#[0-9a-f]{6});/g)].map((achado) => [achado[1]!, achado[2]!]));
}
const luz = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contraste = (a: string, b: string) => (Math.max(luz(a), luz(b)) + 0.05) / (Math.min(luz(a), luz(b)) + 0.05);

for (const [tema, paleta, texto] of [['claro', cores(false), 'brand-600'], ['escuro', cores(true), 'brand-400']] as const) {
  test(`paleta no tema ${tema}: todo texto passa do contraste mínimo (4,5)`, () => {
    const fundos = ['canvas', 'surface', 'surface-lighter'];
    const pares: Array<[string, string]> = [
      ...['ink', 'ink-soft', 'ink-muted', 'ink-faint', 'danger', 'success', 'orange-dark', 'purple', texto].flatMap((cor) => fundos.map((fundo): [string, string] => [cor, fundo])),
      ['on-brand', 'brand-600'], ['on-brand', 'brand-500'], ['surface', 'danger'], ['surface', 'success'], ['surface', 'orange'],
      ['brand-700', 'brand-50'], ['brand-700', 'brand-100'], ['danger', 'danger-soft'], ['success', 'success-soft'], ['orange-dark', 'orange-soft'], ['purple', 'purple-soft'],
    ];
    const fracos = pares.map(([cor, fundo]) => `${cor} em ${fundo}: ${contraste(paleta[cor]!, paleta[fundo]!).toFixed(2)}`).filter((linha) => !(Number(linha.split(': ')[1]) >= 4.5));
    assert.deepEqual(fracos, []);
  });
}

test('barra do celular tem a cor do fundo das telas', () => {
  assert.equal(THEME_COLORS.light, cores(false).canvas);
  assert.equal(THEME_COLORS.dark, cores(true).canvas);
});

test('tela nova não usa cor fixa, que não acompanharia o tema', () => {
  // Têm paleta própria: TV, ranking, login e a janela escura do portal (Modal). O botão de ligar é sempre branco.
  const livres = /Tv|[\\/]ranking[\\/]|LoginPage|InstallAppBanner|[\\/]Modal\.tsx|ToggleAtivo|PermissoesAgrupadas|ModalOverlay/;
  const fixa = /(?<![\w-])(?:text|bg|border|from|via|to|ring|shadow|accent|fill|stroke)-(?:slate|gray|zinc|red|rose|orange|amber|yellow|green|emerald|teal|cyan|sky|blue|indigo|violet|pink)-\d+|(?<![\w-])(?:text|bg|border)-(?:white|black)(?![\w-])/g;
  const achadas = readdirSync(SRC, { recursive: true, encoding: 'utf8' })
    .filter((arquivo) => arquivo.endsWith('.tsx') && !livres.test(`/${arquivo}`))
    .flatMap((arquivo) => readFileSync(path.join(SRC, arquivo), 'utf8').split('\n').flatMap((linha, i) => (linha.match(fixa) ?? []).map((classe) => `${arquivo}:${i + 1} ${classe}`)));
  assert.deepEqual(achadas, []);
});
