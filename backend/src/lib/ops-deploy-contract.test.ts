// Contratos do que roda no VPS e não tem teste próprio: crons, poller de alertas e deploy.
// Defeitos que já aconteceram em PRD: script do cron sem permissão de execução (backup de uploads
// nunca rodou), cron que nunca foi instalado (rede) e poller em modo de teste (Telegram mudo).
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const tapQuiver = path.join(repoRoot, 'deploy/tap-quiver');
const cronDir = path.join(tapQuiver, 'cron.d');
const read = (rel: string) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');

function scheduleIds(): string[] {
  const lib = read('deploy/tap-quiver/cron-schedules.lib.sh');
  const block = /SCHEDULE_IDS=\(([^)]*)\)/.exec(lib)?.[1] ?? '';
  return block.split(/\s+/).filter(Boolean);
}

function gitModes(): Map<string, string> | undefined {
  try {
    const out = execFileSync('git', ['ls-files', '-s', 'deploy/tap-quiver'], { cwd: repoRoot, encoding: 'utf8' });
    return new Map(out.trim().split('\n').map((line) => {
      const [meta, file] = line.split('\t');
      return [file!, meta!.split(' ')[0]!];
    }));
  } catch {
    return undefined;
  }
}

test('todo modelo em cron.d está no catálogo do painel Ops e vice-versa', () => {
  const templates = fs.readdirSync(cronDir).sort();
  assert.deepEqual([...scheduleIds()].sort(), templates);
});

test('modelos de cron: LF, linha final e um job com usuário root', () => {
  for (const id of fs.readdirSync(cronDir)) {
    const text = fs.readFileSync(path.join(cronDir, id), 'utf8');
    assert.doesNotMatch(text, /\r/, `${id} com CRLF: o cron do Ubuntu ignora a linha`);
    assert.ok(text.endsWith('\n'), `${id} sem quebra de linha no fim: o cron ignora a última linha`);
    const jobs = text.split('\n').filter((l) => /^[0-9*]/.test(l));
    assert.equal(jobs.length, 1, `${id} deve ter um job`);
    assert.match(jobs[0]!, /^\S+ \S+ \S+ \S+ \S+ root /, `${id} sem usuário root`);
  }
});

test('script chamado pelo cron existe e é executável no git', () => {
  const modes = gitModes();
  for (const id of fs.readdirSync(cronDir)) {
    const text = fs.readFileSync(path.join(cronDir, id), 'utf8');
    for (const [, rel] of text.matchAll(/\/opt\/quiver-tap\/(deploy\/\S+\.sh)/g)) {
      assert.ok(fs.existsSync(path.join(repoRoot, rel!)), `${id} chama ${rel}, que não existe`);
      if (modes) assert.equal(modes.get(rel!), '100755', `${rel} precisa de chmod +x (git update-index --chmod=+x): o cron chama o script direto`);
    }
  }
});

test('deploy instala os crons que faltam depois de publicar, sem derrubar a publicação', () => {
  const deploy = read('deploy/tap-quiver/deploy-prd.sh');
  const ok = deploy.indexOf('history "ok"');
  const call = deploy.indexOf('\ninstall_missing_crons\n');
  assert.ok(ok > 0 && call > ok, 'install_missing_crons roda depois do history "ok"');
  assert.match(deploy, /schedule_install_missing "\$COMPOSE_DIR\/cron\.d"/);
  assert.match(deploy, /AVISO: falha ao instalar crons/);
  const lib = read('deploy/tap-quiver/cron-schedules.lib.sh');
  assert.match(lib, /\$id\.disabled/, 'respeita cron desligado no painel');
});

test('schedule_install_missing só instala o que falta e respeita o painel Ops', { skip: process.platform === 'win32' ? 'bash do Windows pode ser o do WSL; simulado à mão no Git Bash' : false }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cron-d-'));
  try {
    fs.writeFileSync(path.join(dir, 'quiver-tap-backup'), '30 5 * * * root echo horario-do-ops\n');
    fs.writeFileSync(path.join(dir, 'docker-image-prune.disabled'), '23 5 * * * root echo desligado\n');
    const run = () => execFileSync('bash', ['-c', `source "${tapQuiver}/cron-schedules.lib.sh"; schedule_install_missing "${cronDir}"`], {
      env: { ...process.env, CRON_DIR: dir }, encoding: 'utf8',
    }).trim().split('\n').filter(Boolean);
    const first = run();
    assert.ok(first.includes('quiver-tap-host-net'));
    assert.ok(first.includes('quiver-tap-backup-uploads'));
    assert.ok(!first.includes('quiver-tap-backup'), 'não sobrescreve horário trocado');
    assert.ok(!first.includes('docker-image-prune'), 'não religa cron desligado');
    assert.deepEqual(run(), [], 'segunda vez não instala nada');
    assert.match(fs.readFileSync(path.join(dir, 'quiver-tap-backup'), 'utf8'), /horario-do-ops/);
    assert.equal(fs.statSync(path.join(dir, 'quiver-tap-host-net')).mode & 0o777, 0o644);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('poller de PRD entrega de verdade: compose força OBS_ALERT_TELEGRAM_DRY_RUN=false', () => {
  const compose = read('deploy/tap-quiver/docker-compose.alerts.yml');
  assert.match(compose, /^\s+OBS_ALERT_TELEGRAM_DRY_RUN: "false"$/m);
  const example = read('deploy/tap-quiver/.env.alert-poller.example');
  assert.doesNotMatch(example, /^OBS_ALERT_TELEGRAM_DRY_RUN=true$/m, 'o exemplo não pode nascer em modo de teste');
});
