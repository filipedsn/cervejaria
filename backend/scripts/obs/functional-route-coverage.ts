/**
 * TAP-209 — confere se TODA rota registrada na API tem nome de negócio no catálogo da trilha
 * funcional e tradução no dicionário. Sobe o app em memória (sem escutar porta) com o
 * .env.development e sai com código 1 se faltar alguma.
 *
 * Uso: node --import ../scripts/node24-tsx-host.mjs --import tsx scripts/obs/functional-route-coverage.ts
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

for (const raw of readFileSync(join(import.meta.dirname, '..', '..', '.env.development'), 'utf8').split(/\r?\n/)) {
  const m = raw.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
  if (!m) continue;
  let v = m[2]!;
  if (/^(["']).*\1$/.test(v)) v = v.slice(1, -1);
  process.env[m[1]!] ??= v;
}

const { buildApp } = await import('../../src/app.js');
const { actionSpecFor } = await import('../../src/lib/functional/action-catalog.js');
const { ACTION_LABELS } = await import('../../src/lib/functional/field-dictionary.js');

/** Fora da trilha de propósito (saúde, lote de eventos de UI, webhook do Kibana) ou nome dado no handler. */
const IGNORADAS = [/^\/api\/(health|ready|audit\/events|observability\/kibana-alert)/];
const NOME_NO_HANDLER = new Set(['GET /api/operacao/comandas', 'GET /api/operacao/comandas/:id']);

const app = await buildApp();
const rotas: Array<{ method: string; url: string }> = [];
await app.ready();
// printRoutes junta parâmetros de nomes diferentes (":id|:pedidoId"); a lista sai da árvore.
const stack: string[] = [];
for (const line of app.printRoutes({ commonPrefix: false }).split(/\r?\n/)) {
  const m = line.match(/[├└]── /);
  if (!m || m.index === undefined) continue;
  const depth = m.index / 4;
  const rest = line.slice(m.index + 4);
  const mm = rest.match(/^(.*) \(([^)]*)\)$/);
  stack.length = depth;
  stack.push(mm ? mm[1]! : rest);
  for (const method of (mm?.[2] ?? '').split(',').map((s) => s.trim()).filter((s) => s && s !== 'HEAD' && s !== 'OPTIONS')) {
    rotas.push({ method, url: stack.join('') });
  }
}
await app.close();

function variantes(url: string): string[] {
  let out = [''];
  for (const parte of url.split(/(:[A-Za-z]+\|:[A-Za-z]+)/)) {
    const opcoes = parte.includes('|') ? parte.split('|') : [parte];
    out = out.flatMap((prefixo) => opcoes.map((o) => prefixo + o));
  }
  return [...new Set(out.map((u) => u.replace(/\/+/g, '/').replace(/(.)\/$/, '$1')))];
}

const semNome: string[] = [];
const semTraducao: string[] = [];
for (const r of rotas) {
  const vs = variantes(r.url);
  if (IGNORADAS.some((re) => re.test(vs[0]!))) continue;
  if (vs.some((v) => NOME_NO_HANDLER.has(`${r.method} ${v}`))) continue;
  const spec = vs.map((v) => actionSpecFor(r.method, v)).find(Boolean);
  if (!spec) { semNome.push(`${r.method} ${vs.join(' | ')}`); continue; }
  if (!ACTION_LABELS[spec.name]) semTraducao.push(`${r.method} ${vs[0]} → ${spec.name}`);
}
console.log(JSON.stringify({ rotas: rotas.length, semNome: [...new Set(semNome)], semTraducao: [...new Set(semTraducao)] }, null, 2));
if (semNome.length || semTraducao.length) process.exitCode = 1;
process.exit();
