import { config } from './config.mjs';
import { cached, collect, firstLine, run } from './exec.mjs';

const SSH_OPTIONS = ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=10'];
const CACHE_MS = 60_000;

/** Mesmas regras de deploy/tap-quiver/kibana-access.py, que revalida tudo no servidor. */
export const EMAIL_RE = /^[a-z0-9][a-z0-9._+-]{0,63}@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,24}$/;
export const normalizeEmail = (value) => String(value ?? '').trim().toLowerCase();

export const ACCESS_ROLES = Object.freeze([
  { id: 'viewer', label: 'Só leitura', help: 'vê painéis, buscas e dados, sem alterar nada' },
  { id: 'editor', label: 'Edição', help: 'também cria e altera painéis, buscas e alertas' },
]);

/** Chama o comando restrito do VPS. O erro nunca leva o stdout: ele pode conter a senha provisória. */
export async function changeAccess(args) {
  const result = await run('ssh', [...SSH_OPTIONS, config.accessSshHost, ...args], { timeoutMs: 90_000 });
  if (result.code !== 0) throw new Error(firstLine(result.stderr) || `o servidor recusou (código ${result.code})`);
  try {
    return JSON.parse(result.stdout);
  } catch {
    throw new Error('o servidor respondeu algo que o painel não entende; confira a lista antes de tentar de novo');
  }
}

export function readAccess({ force = false } = {}) {
  return cached('access', CACHE_MS, () => collect(() => changeAccess(['list'])), force);
}

const roleOf = (user) => ACCESS_ROLES.find((r) => user?.roles.length === 1 && r.id === user.roles[0]) ?? null;

/** Junta os dois cadastros pelo e-mail e diz, em cada linha, o que falta e o que dá para fazer. */
export function accessView(read) {
  if (!read?.ok) return { ok: false, error: read?.error ?? 'sem resposta do servidor', items: [], system: [], roles: ACCESS_ROLES };
  const { cloudflare, kibana } = read.data;
  const problems = [
    cloudflare.ok ? null : `Cloudflare: ${cloudflare.error}`,
    kibana.ok ? null : `Kibana: ${kibana.error}`,
  ].filter(Boolean);
  if (problems.length) return { ok: false, error: problems.join(' · '), items: [], system: [], roles: ACCESS_ROLES };

  const allowed = new Set(cloudflare.detail.emails);
  const users = new Map(kibana.detail.filter((u) => u.managed).map((u) => [u.username, u]));
  const items = [...new Set([...allowed, ...users.keys()])].map((email) => {
    const user = users.get(email);
    const passes = allowed.has(email);
    const logs = Boolean(user?.enabled);
    const role = roleOf(user);
    const status = passes && logs ? 'active' : passes ? 'no-kibana' : logs ? 'no-cloudflare' : 'removed';
    return { email, status, role: role?.id ?? null, roleText: user ? (role?.label ?? `outro (${user.roles.join(', ') || 'nenhum'})`) : '—', cloudflare: passes, kibana: logs };
  });
  const order = ['no-cloudflare', 'no-kibana', 'active', 'removed'];
  items.sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status) || a.email.localeCompare(b.email));
  return {
    ok: true,
    items,
    otherRules: cloudflare.detail.otherRules,
    system: kibana.detail.filter((u) => !u.managed).map(({ username, roles, enabled }) => ({ username, roles, enabled })),
    roles: ACCESS_ROLES,
  };
}
