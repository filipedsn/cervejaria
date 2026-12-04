/**
 * TAP-209 — portão de cobertura da trilha funcional. Sobe o app em memória (sem escutar
 * porta) com o .env.development, lista TODAS as rotas registradas e confere, para cada uma:
 *
 *  1. nome de negócio no catálogo (ou no handler) e tradução no dicionário;
 *  2. tela de negócio (semantic-screen.ts) — nada de "unresolved" no Kibana;
 *  3. emissão: a rota gera documento (sempre, ou 1× a cada 10 min se for polling).
 *     Só ficam fora as rotas técnicas da lista SKIP_ALWAYS_PREFIXES do próprio hook;
 *  4. fonte da frase em toda escrita: `describe` no catálogo ou `frase: 'fato'`.
 *
 * Grava docs/observability/INVENTARIO-ROTAS.md (gerado; não editar à mão).
 * Com --check, não grava: falha se o inventário do repositório estiver desatualizado.
 *
 * Uso: node --import ../scripts/node24-tsx-host.mjs --import tsx scripts/obs/functional-route-coverage.ts [--check]
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

// Local: .env.development. CI (sem o arquivo): o exemplo versionado basta, o app só sobe em memória.
const envDir = join(import.meta.dirname, '..', '..');
const envFile = process.env.COVERAGE_ENV_FILE
  ?? (existsSync(join(envDir, '.env.development')) ? join(envDir, '.env.development') : join(envDir, '.env.development.example'));
for (const raw of readFileSync(envFile, 'utf8').split(/\r?\n/)) {
  const m = raw.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
  if (!m) continue;
  let v = m[2]!;
  if (/^(["']).*\1$/.test(v)) v = v.slice(1, -1);
  process.env[m[1]!] ??= v;
}

const { buildApp } = await import('../../src/app.js');
const { actionSpecFor } = await import('../../src/lib/functional/action-catalog.js');
const { ACTION_LABELS } = await import('../../src/lib/functional/field-dictionary.js');
const { screenForHttp } = await import('../../src/lib/audit/semantic-screen.js');
const { shouldSkipFunctional, SKIP_ALWAYS_PREFIXES } = await import('../../src/lib/audit-hooks.js');
const { isPollingGet, POLLING_WINDOW_MS } = await import('../../src/lib/functional/polling-gate.js');

/** Nome e frase declarados no próprio handler (setActionName/addActionFact). */
const NOME_NO_HANDLER: Record<string, string> = {
  'GET /api/operacao/comandas': 'comanda.filtrar',
  'GET /api/operacao/comandas/:id': 'comanda.consultar',
};
/** Por que cada prefixo técnico fica fora da trilha. */
const MOTIVO_FORA: Record<string, string> = {
  '/api/health': 'verificação de saúde (monitoramento), sem ação de pessoa',
  '/api/ready': 'verificação de prontidão (deploy), sem ação de pessoa',
  '/api/audit/events': 'lote de eventos de tela; cada evento já vira registro próprio',
  '/api/observability/kibana-alert': 'webhook do alerta do Kibana (integração técnica)',
};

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

type Linha = { method: string; rota: string; acao: string; traducao: string; tela: string; emissao: string; frase: string };
const linhas: Linha[] = [];
const falhas = { semNome: [] as string[], semTraducao: [] as string[], semTela: [] as string[], semEmissao: [] as string[], escritaSemFrase: [] as string[] };
const vistas = new Set<string>();

for (const r of rotas) {
  // A árvore funde parâmetros de rotas irmãs; vale a variante que existe no catálogo/handler.
  const vs = variantes(r.url);
  const real = vs.find((v) => NOME_NO_HANDLER[`${r.method} ${v}`] || actionSpecFor(r.method, v)) ?? vs[0]!;
  for (const rota of [real]) {
    const chave = `${r.method} ${rota}`;
    if (vistas.has(chave)) continue;
    vistas.add(chave);
    const amostra = rota.replace(/:[A-Za-z]+/g, 'x');
    const prefixoFora = SKIP_ALWAYS_PREFIXES.find((p) => amostra.startsWith(p));
    if (shouldSkipFunctional(amostra, r.method)) {
      if (!prefixoFora) falhas.semEmissao.push(chave);
      linhas.push({ method: r.method, rota, acao: '—', traducao: '—', tela: '—', emissao: `fora da trilha: ${MOTIVO_FORA[prefixoFora ?? ''] ?? 'sem motivo registrado'}`, frase: '—' });
      continue;
    }
    const spec = actionSpecFor(r.method, rota);
    const nome = NOME_NO_HANDLER[chave] ?? spec?.name;
    if (!nome) falhas.semNome.push(chave);
    const traducao = nome ? ACTION_LABELS[nome] : undefined;
    if (nome && !traducao) falhas.semTraducao.push(`${chave} → ${nome}`);
    const tela = screenForHttp(r.method, rota);
    if (!tela) falhas.semTela.push(chave);
    const escrita = r.method !== 'GET';
    let frase = 'genérica (leitura)';
    if (NOME_NO_HANDLER[chave]) frase = 'handler';
    else if (spec?.describe) frase = 'catálogo';
    else if (spec?.frase === 'fato') frase = 'fato da regra';
    else if (escrita) { frase = 'FALTA'; falhas.escritaSemFrase.push(`${chave} → ${nome ?? '?'}`); }
    const emissao = isPollingGet(amostra, r.method) ? `1× a cada ${POLLING_WINDOW_MS / 60_000} min por pessoa (polling)` : 'sempre';
    linhas.push({ method: r.method, rota, acao: nome ?? 'FALTA', traducao: traducao ?? 'FALTA', tela: tela ?? 'FALTA', emissao, frase });
  }
}

linhas.sort((a, b) => a.rota.localeCompare(b.rota) || a.method.localeCompare(b.method));
const total = linhas.length;
const fora = linhas.filter((l) => l.emissao.startsWith('fora')).length;
const polling = linhas.filter((l) => l.emissao.includes('polling')).length;
const esc = (t: string) => t.replace(/\|/g, '\\|');
const md = [
  '# Inventário de rotas da trilha funcional',
  '',
  '> Gerado por `backend/scripts/obs/functional-route-coverage.ts`. Não edite à mão: rode o script.',
  '',
  `Rotas: **${total}** · na trilha: **${total - fora}** (${polling} de atualização automática, registradas 1× a cada ${POLLING_WINDOW_MS / 60_000} min por pessoa) · fora de propósito: **${fora}** (técnicas).`,
  '',
  'Colunas: **Ação** = `app.action.name`; **Tela** = `ui.screen`; **Frase** = de onde sai o "O que aconteceu" (`app.summary`) quando a ação dá certo:',
  '`catálogo` (describe), `fato da regra` (addActionFact / transação), `handler`, `genérica (leitura)` = tradução · tela · status · SQL. Recusas sempre saem como "Recusado: <ação> · <motivo>".',
  '',
  '| Método | Rota | Ação | Tradução | Tela | Emissão | Frase |',
  '|---|---|---|---|---|---|---|',
  ...linhas.map((l) => `| ${l.method} | \`${esc(l.rota)}\` | ${l.acao === '—' ? '—' : `\`${l.acao}\``} | ${esc(l.traducao)} | ${esc(l.tela)} | ${esc(l.emissao)} | ${l.frase} |`),
  '',
].join('\n');

const destino = join(import.meta.dirname, '..', '..', '..', 'docs', 'observability', 'INVENTARIO-ROTAS.md');
const check = process.argv.includes('--check');
let desatualizado = false;
if (check) {
  desatualizado = !existsSync(destino) || readFileSync(destino, 'utf8').replace(/\r\n/g, '\n') !== md;
} else {
  writeFileSync(destino, md);
}

const resumo = {
  rotas: rotas.length,
  linhas: total,
  naTrilha: total - fora,
  polling,
  foraDePropósito: fora,
  ...Object.fromEntries(Object.entries(falhas).map(([k, v]) => [k, [...new Set(v)]])),
  ...(check ? { inventarioDesatualizado: desatualizado } : { inventario: 'docs/observability/INVENTARIO-ROTAS.md' }),
};
console.log(JSON.stringify(resumo, null, 2));
if (Object.values(falhas).some((v) => v.length) || desatualizado) process.exitCode = 1;
process.exit();
