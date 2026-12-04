import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { CASE_STEM_RE, readCase, resolveCasePaths, _test } from './agent.mjs';

test('stem de caso: só case-AAAAMMDD-HHMMSS-id seguro', () => {
  assert.ok(CASE_STEM_RE.test('case-20261130-231117-fixture00000001'));
  assert.equal(CASE_STEM_RE.test('../case-20261130-231117-x'), false);
  assert.equal(CASE_STEM_RE.test('case-20261130-231117-x/../y'), false);
  assert.equal(CASE_STEM_RE.test('case-2026-fixture'), false);
});

test('resolveCasePaths recusa id fora do padrão', () => {
  assert.equal(resolveCasePaths('../secret'), null);
  assert.equal(resolveCasePaths('case-../../../etc'), null);
});

test('listCases resume JSON sanitizado por mtime', () => {
  const dir = join(mkdtempSync(join(tmpdir(), 'ops-agent-cases-')), 'agent-cases');
  mkdirSync(dir, { recursive: true });
  const id = 'case-20261130-231117-fixture00000001';
  writeFileSync(
    join(dir, `${id}.json`),
    JSON.stringify({
      handoffId: 'fixture00000001',
      generatedAt: '2026-11-30T23:11:17.072Z',
      verdict: 'REDE_CLIENTE',
      confidence: 'medium',
      llmStatus: 'skipped',
      plane: { status: 'skipped' },
      handoff: { detectorId: 'public-site-down', title: 'Site fora' },
    }),
  );
  writeFileSync(join(dir, `${id}.md`), '# caso\n');
  writeFileSync(join(dir, 'ignore-me.txt'), 'nope');
  const items = _test.listCases(10, dir);
  assert.equal(items.length, 1);
  assert.equal(items[0].verdict, 'REDE_CLIENTE');
  assert.equal(items[0].detectorId, 'public-site-down');
  assert.equal(items[0].planeStatus, 'skipped');
});

test('readCase devolve null para id inexistente válido', () => {
  assert.equal(readCase('case-19990101-000000-missingfilexxxx'), null);
});
