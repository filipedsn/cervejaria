import assert from 'node:assert/strict';
import { execFile, spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, beforeEach, test } from 'node:test';
import { accessView, EMAIL_RE } from './access.mjs';
import { ROOT } from './config.mjs';

const SCRIPT = join(ROOT, 'deploy', 'tap-quiver', 'kibana-access.py');
const python = ['python3', 'python'].find((cmd) => spawnSync(cmd, ['-c', 'print(1)']).stdout?.toString().trim() === '1');
const skip = !python && !process.env.CI ? 'sem Python neste PC' : false;

/* Cloudflare e Elasticsearch de mentira, com estado, no mesmo servidor. */
let group;
let users;
let revoked;
let failing;
let server;
let envFile;

before(async () => {
  server = createServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const body = raw ? JSON.parse(raw) : null;
    const send = (status, data) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(data));
    const key = `${req.method} ${req.url}`;
    if (failing && key.includes(failing)) return send(500, { error: 'senha-admin token-cf' });
    if (req.url.startsWith('/cf/')) {
      if (req.headers.authorization !== 'Bearer token-cf') return send(403, {});
      if (key === 'GET /cf/accounts/conta/access/groups/grupo') return send(200, { success: true, result: group });
      if (key === 'PUT /cf/accounts/conta/access/groups/grupo') {
        group = { id: 'grupo', ...body };
        return send(200, { success: true, result: group });
      }
      if (key === 'POST /cf/accounts/conta/access/organizations/revoke_user') {
        revoked.push(body.email);
        return send(200, { success: true, result: true });
      }
      return send(404, {});
    }
    if (req.headers.authorization !== `Basic ${Buffer.from('elastic:senha-admin').toString('base64')}`) return send(401, {});
    if (key === 'GET /_security/user') return send(200, users);
    const [, name, action] = req.url.match(/^\/_security\/user\/([^/]+)(\/_disable)?$/) ?? [];
    const user = decodeURIComponent(name ?? '');
    if (req.method === 'GET') return users[user] ? send(200, { [user]: users[user] }) : send(404, {});
    if (action) users[user].enabled = false;
    else users[user] = { ...body, password: body.password ?? users[user].password };
    return send(200, {});
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const dir = mkdtempSync(join(tmpdir(), 'ops-access-'));
  envFile = join(dir, 'access.env');
  writeFileSync(
    envFile,
    [`CF_ACCOUNT_ID=conta`, `CF_GROUP_ID=grupo`, `CF_API_TOKEN=token-cf`, `CF_API_BASE=${base}/cf`, `ES_URL=${base}`, `ES_PASSWORD=senha-admin`, `LOCK_FILE=${join(dir, 'lock')}`].join('\n'),
  );
});
after(() => server.close());
beforeEach(() => {
  group = { id: 'grupo', name: 'Kibana PRD', include: [{ email: { email: 'dona@exemplo.com' } }], exclude: [], require: [{ geo: { country_code: 'BR' } }], is_default: false };
  users = {
    elastic: { roles: ['superuser'], enabled: true, metadata: { _reserved: true } },
    'quiver-obs-admin': { roles: ['quiver-obs-admin'], enabled: true, metadata: {} },
  };
  revoked = [];
  failing = null;
});

function access(command) {
  return new Promise((resolve) => {
    execFile(python, [SCRIPT], { env: { ...process.env, KIBANA_ACCESS_ENV: envFile, SSH_ORIGINAL_COMMAND: command } }, (error, stdout, stderr) => {
      assert.ok(!`${stdout}${stderr}`.match(/senha-admin|token-cf/), 'a chave do servidor vazou na resposta');
      resolve({ code: error?.code ?? 0, stderr, out: stdout ? JSON.parse(stdout) : null });
    });
  });
}
const emails = () => group.include.map((r) => r.email?.email ?? '(regra)');

test('comando: só aceita os verbos, e-mails e papéis previstos', { skip }, async () => {
  for (const bad of ['', 'sh', 'list x', 'grant a@b.com', 'grant a@b.com superuser', 'grant a@b.com viewer x', 'revoke elastic', 'revoke ../a@b.com', 'grant A@b.com viewer', 'revoke a@b.com;id']) {
    assert.equal((await access(bad)).code, 64, bad);
  }
  assert.deepEqual(emails(), ['dona@exemplo.com']);
});

test('liberar: cria nos dois lados, preserva as outras regras e devolve a senha uma vez', { skip }, async () => {
  const { out } = await access('grant ana@exemplo.com viewer');
  assert.deepEqual([out.cloudflare.detail, out.kibana.detail], ['added', 'created']);
  assert.match(out.password, /^[A-Za-z2-9]{5}(-[A-Za-z2-9]{5}){3}$/);
  assert.deepEqual(emails(), ['dona@exemplo.com', 'ana@exemplo.com']);
  assert.deepEqual([group.name, group.require], ['Kibana PRD', [{ geo: { country_code: 'BR' } }]]);
  assert.deepEqual(users['ana@exemplo.com'].roles, ['viewer']);
  assert.equal(users['ana@exemplo.com'].password, out.password);

  const again = (await access('grant ana@exemplo.com viewer')).out;
  assert.deepEqual([again.cloudflare.detail, again.kibana.detail, again.password], ['already', 'already', undefined]);
});

test('papel e senha: só de quem tem usuário ativo; mudar o papel não troca a senha', { skip }, async () => {
  const { password } = (await access('grant ana@exemplo.com viewer')).out;
  assert.equal((await access('role ana@exemplo.com editor')).out.kibana.ok, true);
  assert.deepEqual([users['ana@exemplo.com'].roles, users['ana@exemplo.com'].password], [['editor'], password]);
  const reset = (await access('reset-password ana@exemplo.com')).out;
  assert.notEqual(reset.password, password);
  assert.deepEqual([users['ana@exemplo.com'].roles, users['ana@exemplo.com'].password], [['editor'], reset.password]);
  assert.equal((await access('role dona@exemplo.com editor')).out.kibana.ok, false);
  assert.equal(users['dona@exemplo.com'], undefined);
});

test('remover: fecha os dois lados e a sessão; liberar de novo troca a senha', { skip }, async () => {
  const { password } = (await access('grant ana@exemplo.com viewer')).out;
  const { out } = await access('revoke ana@exemplo.com');
  assert.deepEqual([out.cloudflare.detail, out.session.ok, out.kibana.detail], ['removed', true, 'disabled']);
  assert.deepEqual([emails(), revoked, users['ana@exemplo.com'].enabled], [['dona@exemplo.com'], ['ana@exemplo.com'], false]);
  assert.equal((await access('role ana@exemplo.com editor')).out.kibana.ok, false);
  assert.equal(users['ana@exemplo.com'].enabled, false);
  const back = (await access('grant ana@exemplo.com viewer')).out;
  assert.equal(back.kibana.detail, 'reactivated');
  assert.notEqual(back.password, password);
});

test('travas: último e-mail da Cloudflare e contas criadas fora do painel', { skip }, async () => {
  const last = (await access('revoke dona@exemplo.com')).out;
  assert.match(last.cloudflare.error, /último e-mail/);
  assert.deepEqual([emails(), revoked], [['dona@exemplo.com'], []]);

  users['bia@exemplo.com'] = { roles: ['superuser'], enabled: true, metadata: {}, password: 'x' };
  for (const command of ['grant bia@exemplo.com viewer', 'role bia@exemplo.com viewer', 'reset-password bia@exemplo.com', 'revoke bia@exemplo.com']) {
    assert.match((await access(command)).out.kibana.error, /não foi criado pelo painel/);
  }
  assert.deepEqual([users['bia@exemplo.com'].roles, users['bia@exemplo.com'].password, emails()], [['superuser'], 'x', ['dona@exemplo.com']]);
});

test('falha de um lado: não cria no Kibana sem a Cloudflare; remover tenta os dois', { skip }, async () => {
  failing = 'PUT /cf/';
  const grant = (await access('grant ana@exemplo.com viewer')).out;
  assert.deepEqual([grant.cloudflare.ok, grant.kibana, grant.password], [false, undefined, undefined]);
  assert.equal(users['ana@exemplo.com'], undefined);

  failing = 'PUT /_security';
  const half = (await access('grant ana@exemplo.com viewer')).out;
  assert.deepEqual([half.cloudflare.ok, half.kibana.ok, half.password], [true, false, undefined]);

  failing = null;
  await access('grant ana@exemplo.com viewer');
  failing = 'PUT /cf/';
  const revoke = (await access('revoke ana@exemplo.com')).out;
  assert.deepEqual([revoke.cloudflare.ok, revoke.kibana.ok, users['ana@exemplo.com'].enabled], [false, true, false]);
});

test('tela: junta os dois cadastros e aponta o que falta, sem mexer nas outras contas', { skip }, async () => {
  await access('grant ana@exemplo.com editor');
  await access('grant caio@exemplo.com viewer');
  await access('revoke caio@exemplo.com');
  await access('grant davi@exemplo.com viewer');
  group.include = [...group.include.filter((r) => r.email.email !== 'davi@exemplo.com'), { email_domain: { domain: 'exemplo.com' } }];
  const view = accessView({ ok: true, data: (await access('list')).out });
  assert.deepEqual(view.items.map((i) => [i.email, i.status, i.roleText]), [
    ['davi@exemplo.com', 'no-cloudflare', 'Só leitura'],
    ['dona@exemplo.com', 'no-kibana', '—'],
    ['ana@exemplo.com', 'active', 'Edição'],
    ['caio@exemplo.com', 'removed', 'Só leitura'],
  ]);
  assert.equal(view.otherRules, 1);
  assert.deepEqual(view.system.map((u) => u.username), ['quiver-obs-admin']);

  failing = 'GET /cf/';
  const broken = accessView({ ok: true, data: (await access('list')).out });
  assert.deepEqual([broken.ok, broken.items], [false, []]);
  assert.match(broken.error, /Cloudflare/);
});

test('painel: mesma regra de e-mail do servidor', () => {
  for (const ok of ['a@b.com', 'ana.silva+obs@sub.exemplo.com.br']) assert.match(ok, EMAIL_RE);
  for (const bad of ['a@b', '-a@b.com', 'a b@c.com', 'a@b.com;id', 'a@b.com\n', '$(id)@b.com']) assert.doesNotMatch(bad, EMAIL_RE);
  assert.equal(accessView({ ok: false, error: 'ssh' }).error, 'ssh');
});
