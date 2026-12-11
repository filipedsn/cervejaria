import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

/**
 * TAP-214: os testes unitários são listados à mão no `test:unit`. Esta trava falha quando um
 * arquivo de teste fica fora da lista sem motivo declarado — antes, 17 testes do backend e 1 do
 * frontend nunca rodavam na CI.
 */

const backendRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const repoRoot = path.resolve(backendRoot, '..');

function listarTestes(dir: string, base: string): string[] {
  const out: string[] = [];
  for (const nome of readdirSync(dir)) {
    if (nome === 'node_modules' || nome === 'dist' || nome.startsWith('.')) continue;
    const abs = path.join(dir, nome);
    if (statSync(abs).isDirectory()) out.push(...listarTestes(abs, base));
    else if (/\.test\.(ts|tsx|mts|mjs)$/.test(nome)) out.push(path.relative(base, abs).split(path.sep).join('/'));
  }
  return out;
}

function scriptsDoPacote(pkgDir: string): string {
  const pkg = JSON.parse(readFileSync(path.join(pkgDir, 'package.json'), 'utf8')) as { scripts?: Record<string, string> };
  return Object.values(pkg.scripts ?? {}).join('\n');
}

/** Testes que rodam por outro caminho ou que saem com o modelo antigo. Cada um precisa de motivo. */
const FORA_DA_LISTA_COM_MOTIVO: Record<string, string> = {
  'scripts/inventory-pdv-unico-env.test.ts': 'ferramenta da migração PDV único (concluída em 2026-10-18); sai com TAP-220/TAP-221',
  'scripts/pdv-unico-catalog-transform.test.ts': 'ferramenta da migração PDV único; sai com TAP-220/TAP-221',
  'scripts/pdv-unico-migration-planner.test.ts': 'ferramenta da migração PDV único; sai com TAP-220/TAP-221',
  'scripts/pdv-unico-snapshot.test.ts': 'ferramenta da migração PDV único; sai com TAP-220/TAP-221',
  'scripts/pdv-unico-business-migrate-env.test.mjs': 'ferramenta da migração PDV único; sai com TAP-220/TAP-221',
  'scripts/pdv-unico-commerce-qa-manifest.test.mjs': 'ferramenta da migração PDV único; sai com TAP-220/TAP-221',
  'scripts/pdv-unico-git-snapshot-import-audit.test.mjs': 'ferramenta da migração PDV único; sai com TAP-220/TAP-221',
  'scripts/pdv-unico-payment-session-classifier.test.mjs': 'ferramenta da migração PDV único; sai com TAP-220/TAP-221',
  'scripts/pdv-unico-representative-photo.test.mjs': 'ferramenta da migração PDV único; sai com TAP-220/TAP-221',
  'scripts/pdv-unico-transacao-log-comparison.test.mjs': 'ferramenta da migração PDV único; sai com TAP-220/TAP-221',
};

/**
 * `*.isolated.test.*` e `*.qa.test.*` exigem Postgres descartável (validateIsolatedQaEnvironment) e rodam pelos
 * `run-*-disposable-qa.mjs` / `run-isolated-qa.mjs`, nunca no test:unit.
 */
function rodaEmQaIsolado(arquivo: string): boolean {
  return /\.(isolated|qa)\.test\./.test(arquivo);
}

test('todo teste do backend está em algum script do package.json ou tem motivo declarado', () => {
  const scripts = scriptsDoPacote(backendRoot);
  const fora = [...listarTestes(path.join(backendRoot, 'src'), backendRoot), ...listarTestes(path.join(backendRoot, 'scripts'), backendRoot)]
    .filter((f) => !scripts.includes(f) && !rodaEmQaIsolado(f) && !(f in FORA_DA_LISTA_COM_MOTIVO));
  assert.deepEqual(fora, [], `Testes que nunca rodam: inclua no test:unit ou declare o motivo em ${path.basename(fileURLToPath(import.meta.url))}`);
});

test('todo teste unitário do frontend está no test:unit', () => {
  const frontendRoot = path.join(repoRoot, 'frontend');
  const scripts = scriptsDoPacote(frontendRoot);
  const fora = [...listarTestes(path.join(frontendRoot, 'src'), frontendRoot), ...listarTestes(path.join(frontendRoot, 'tests'), frontendRoot)]
    .filter((f) => !scripts.includes(f));
  assert.deepEqual(fora, [], 'Testes do frontend que nunca rodam: inclua no test:unit do frontend');
});

test('exceções declaradas ainda existem (evita lista velha)', () => {
  const todos = new Set(listarTestes(path.join(backendRoot, 'scripts'), backendRoot));
  for (const f of Object.keys(FORA_DA_LISTA_COM_MOTIVO)) assert.ok(todos.has(f), `${f} não existe mais: remova da lista de exceções`);
});
