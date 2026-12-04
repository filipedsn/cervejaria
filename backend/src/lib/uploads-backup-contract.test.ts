import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

test('backup-uploads.sh cita o volume vps_uploads_data e o restore', () => {
  const script = readFileSync(path.join(repoRoot, 'deploy/tap-quiver/backup-uploads.sh'), 'utf8');
  assert.match(script, /vps_uploads_data/);
  assert.match(script, /UPLOADS_VOLUME/);
  assert.match(script, /Restore/);
  assert.match(script, /tar -xzf/);
});

test('.gitignore cobre dumps e envs sensíveis de PRD', () => {
  const gitignore = readFileSync(path.join(repoRoot, '.gitignore'), 'utf8');
  for (const pattern of ['*.dump', 'backup-postgres.env', '.env.staging.bak*', 'support-analyst-prd.env']) {
    assert.ok(gitignore.split(/\r?\n/).includes(pattern), `faltou ${pattern} no .gitignore`);
  }
});
