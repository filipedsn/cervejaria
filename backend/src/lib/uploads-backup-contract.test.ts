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

test('cópia dos snapshots do Elastic: job vigiado pelas regras, espelho com trava e restore documentado', () => {
  const script = readFileSync(path.join(repoRoot, 'deploy/tap-quiver/backup-elastic-snapshots.sh'), 'utf8');
  const alerts = readFileSync(path.join(repoRoot, 'backend/scripts/obs/kibana-alerts.ts'), 'utf8');
  assert.match(script, /"job":"elastic_snapshot_offsite"/);
  assert.match(alerts, /backupJob\(ns, 'elastic_snapshot_offsite', 'elastic'\)/, 'o job do script precisa ser o mesmo das regras');
  assert.match(script, /rclone sync/);
  assert.match(script, /LOCAL_FILES \* 2 < REMOTE_FILES/, 'trava contra espelhar um repositório perdido');
  assert.match(script, /index\.latest/);
  assert.match(script, /_restore/);
  assert.doesNotMatch(script, /\r/, 'CRLF quebra o bash no VPS');
});
