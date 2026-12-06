/**
 * TAP-209 — aplica o catálogo de alertas (kibana-alerts.ts) num ambiente.
 *
 *   dev                 → Elastic/Kibana local (deploy/observability/.env.observability)
 *   prd --confirm-prd   → PRODUÇÃO (.env.observability.prd). Só com autorização explícita.
 *   --check             → valida as consultas ES|QL nos dados reais e mostra o plano; não grava nada.
 *
 * Passos: índice de eventos e conector `.index` → campos que as consultas leem → valida cada
 * consulta ES|QL (para tudo se alguma falhar) → grava as regras com as ações do Telegram →
 * apaga as aposentadas → lê de volta e confere que toda regra tem a ação `.index`.
 *
 * Uso (em backend/): node --import ../scripts/node24-tsx-host.mjs --import tsx scripts/obs/kibana-alerts-apply.ts dev [--check]
 */
import { join } from 'node:path';
import { assertTargetHosts, readEnv } from './kibana-dashboards-apply.js';
import { ALERT_EVENTS_INDEX, ALERT_EVENTS_MAPPINGS, CONNECTOR_NAME, RETIRED_RULES, alertRules, type Ns } from './kibana-alerts.js';

const root = join(import.meta.dirname, '..', '..', '..');
const ENV_FILE: Record<Ns, string> = { dev: '.env.observability', prd: '.env.observability.prd' };

type Res = { status: number; text: string };
type Rule = { id: string; name: string; enabled: boolean; actions: { group: string; id: string; connector_type_id?: string }[] };

const windowMs = (size: number, unit: string) => size * ({ m: 60_000, h: 3_600_000, d: 86_400_000 } as Record<string, number>)[unit]!;

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const ns = args[0] as Ns;
  if (ns !== 'dev' && ns !== 'prd') throw new Error('use: dev | prd [--check] [--confirm-prd]');
  const check = args.includes('--check');
  if (ns === 'prd' && !check && !args.includes('--confirm-prd')) throw new Error('PRD grava só com --confirm-prd (e autorização explícita); use --check para validar');

  const env = readEnv(join(root, 'deploy', 'observability', ENV_FILE[ns]));
  const es = (env.ELASTICSEARCH_URL || (ns === 'dev' ? 'http://localhost:9200' : '')).replace(/\/$/, '');
  const kb = (env.KIBANA_URL || (ns === 'dev' ? 'http://localhost:5601' : '')).replace(/\/$/, '');
  if (!es || !kb) throw new Error(`ELASTICSEARCH_URL/KIBANA_URL ausentes em deploy/observability/${ENV_FILE[ns]}`);
  assertTargetHosts(ns, [es, kb]);
  const user = env.ELASTIC_ADMIN_USER || env.ELASTIC_USER;
  const pass = env.ELASTIC_ADMIN_PASSWORD || env.ELASTIC_PASSWORD;
  if (!user || !pass) throw new Error(`usuário admin ausente em deploy/observability/${ENV_FILE[ns]}`);
  const auth = `Basic ${Buffer.from(`${user}:${pass}`).toString('base64')}`;
  const scrub = (s: string) => s.split(es).join(`<es-${ns}>`).split(kb).join(`<kibana-${ns}>`);
  const call = async (base: string, method: string, path: string, body?: unknown): Promise<Res> => {
    const headers: Record<string, string> = { authorization: auth, 'kbn-xsrf': 'true', 'elastic-api-version': '2023-10-31' };
    if (body !== undefined) headers['content-type'] = 'application/json';
    const r = await fetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: r.status, text: scrub(await r.text()) };
  };
  const ok = (r: Res, what: string) => { if (r.status >= 300) throw new Error(`${what}: ${r.status} ${r.text.slice(0, 400)}`); return r; };
  const json = <T>(r: Res) => JSON.parse(r.text) as T;
  const exists = async (index: string) => {
    const r = await call(es, 'GET', `/_resolve/index/${encodeURIComponent(index)}`);
    if (r.status !== 200) return false;
    const body = json<{ indices: unknown[]; data_streams: unknown[] }>(r);
    return body.indices.length + body.data_streams.length > 0;
  };

  // 1) Índice de eventos e conector .index
  const eventsIndex = ALERT_EVENTS_INDEX[ns];
  const connectors = json<{ id: string; name: string; connector_type_id: string; config?: { index?: string } }[]>(ok(await call(kb, 'GET', '/api/actions/connectors'), 'listar conectores'));
  let connector = connectors.find((c) => c.name === CONNECTOR_NAME && c.connector_type_id === '.index');
  if (connector && connector.config?.index !== eventsIndex) throw new Error(`conector ${CONNECTOR_NAME} grava em outro índice; esperado ${eventsIndex}`);
  if (!check) {
    if (!(await exists(eventsIndex))) {
      ok(await call(es, 'PUT', `/${eventsIndex}`, { mappings: ALERT_EVENTS_MAPPINGS }), `criar ${eventsIndex}`);
      console.log(`criado ${eventsIndex}`);
    } else {
      // Só os campos que faltam: se o poller já gravou `delivery` antes deste apply, o tipo dinâmico fica.
      const current = json<Record<string, { mappings: { properties?: Record<string, unknown> } }>>(ok(await call(es, 'GET', `/${eventsIndex}/_mapping`), `ler ${eventsIndex}`));
      const mapped = new Set(Object.values(current).flatMap((i) => Object.keys(i.mappings.properties ?? {})));
      const { alertId, rows, delivery } = ALERT_EVENTS_MAPPINGS.properties;
      const missing = Object.fromEntries(Object.entries({ alertId, rows, delivery }).filter(([k]) => !mapped.has(k)));
      if (Object.keys(missing).length) ok(await call(es, 'PUT', `/${eventsIndex}/_mapping`, { properties: missing }), `campos novos em ${eventsIndex}`);
    }
    if (!connector) {
      connector = json(ok(await call(kb, 'POST', '/api/actions/connector', { name: CONNECTOR_NAME, connector_type_id: '.index', config: { index: eventsIndex, refresh: true, executionTimeField: '@timestamp' } }), 'criar conector'));
      console.log(`criado conector ${CONNECTOR_NAME}`);
    }
  }
  const connectorId = connector?.id ?? '<conector a criar>';
  const rules = alertRules(ns, root, connectorId);

  // 2) Campos que as consultas leem (aditivo, só no índice de escrita atual; os templates cobrem os próximos)
  const unmapped = new Set<string>();
  for (const f of rules.flatMap((r) => r.fields ?? [])) {
    const has = json<Record<string, { mappings: Record<string, unknown> }>>(ok(await call(es, 'GET', `/${f.index}/_mapping/field/${f.field}`), `ler ${f.field}`));
    if (Object.values(has).some((i) => Object.keys(i.mappings).length > 0)) continue;
    if (check) { unmapped.add(f.field); console.log(`falta mapear ${f.field} em ${f.index} (será criado ao aplicar)`); continue; }
    const current = json<Record<string, { mappings: { properties?: Record<string, Record<string, unknown>> } }>>(ok(await call(es, 'GET', `/${f.index}/_mapping`), `ler ${f.index}`));
    const attrs = Object.values(current).at(-1)?.mappings.properties?.attributes ?? { type: 'object' };
    const { properties: _p, ...params } = attrs;
    const sub = f.field.replace(/^attributes\./, '');
    ok(await call(es, 'PUT', `/${f.index}/_mapping`, { properties: { attributes: { ...params, properties: { [sub]: { type: f.type } } } } }), `mapear ${f.field}`);
    console.log(`mapeado ${f.field} em ${f.index}`);
  }

  // 3) Valida as consultas ES|QL na janela da regra
  let falhas = 0;
  const skip = new Set<string>();
  for (const r of rules) {
    if (r.needsIndex && !(await exists(r.needsIndex))) { skip.add(r.body.name); console.log(`aguardando dados: ${r.body.name} (${r.needsIndex} ainda não existe)`); continue; }
    const p = r.body.params as { searchType?: string; esqlQuery?: { esql: string }; timeWindowSize: number; timeWindowUnit: string };
    if (p.searchType !== 'esqlQuery') continue;
    if (r.fields?.some((f) => unmapped.has(f.field))) { console.log(`pendente ${r.body.name}: valida depois de mapear os campos`); continue; }
    const since = new Date(Date.now() - windowMs(p.timeWindowSize, p.timeWindowUnit)).toISOString();
    const q = await call(es, 'POST', '/_query', { query: p.esqlQuery!.esql, filter: { range: { '@timestamp': { gte: since } } } });
    if (q.status !== 200) { falhas++; console.log(`FALHA ${r.body.name}: ${q.text.slice(0, 300)}`); }
    else console.log(`ok ${r.body.name}: ${json<{ values: unknown[] }>(q).values.length} linha(s) agora`);
  }
  if (falhas) throw new Error(`${falhas} consulta(s) com falha; nenhuma regra gravada`);

  const listing = json<{ data: Rule[] }>(ok(await call(kb, 'GET', '/api/alerting/rules/_find?per_page=200'), 'listar regras'));
  const byName = new Map<string, Rule[]>();
  for (const r of listing.data) byName.set(r.name, [...(byName.get(r.name) ?? []), r]);
  const retired = RETIRED_RULES.filter((n) => byName.has(n));
  if (check) {
    console.log(`--check: ${rules.length - skip.size} regra(s) a gravar, ${retired.length} a apagar (${retired.join(', ') || 'nenhuma'}); nada gravado`);
    return;
  }

  // 4) Grava as regras (atualiza pelo nome; cria se não existe)
  for (const r of rules) {
    if (skip.has(r.body.name)) continue;
    const found = byName.get(r.body.name) ?? [];
    if (found.length > 1) throw new Error(`regra duplicada no Kibana: ${r.body.name}`);
    const { name, tags, schedule, params, actions } = r.body;
    if (found[0]) {
      ok(await call(kb, 'PUT', `/api/alerting/rule/${found[0].id}`, { name, tags, schedule, params, actions }), `atualizar ${name}`);
      if (!found[0].enabled && r.body.enabled) ok(await call(kb, 'POST', `/api/alerting/rule/${found[0].id}/_enable`), `ligar ${name}`);
      console.log(`atualizada ${name}`);
    } else {
      ok(await call(kb, 'POST', '/api/alerting/rule', r.body), `criar ${name}`);
      console.log(`criada ${name}`);
    }
  }
  for (const name of retired) {
    for (const r of byName.get(name)!) ok(await call(kb, 'DELETE', `/api/alerting/rule/${r.id}`), `apagar ${name}`);
    console.log(`apagada ${name}`);
  }

  // 5) Lê de volta: toda regra gravada leva ao Telegram
  const back = json<{ data: Rule[] }>(ok(await call(kb, 'GET', '/api/alerting/rules/_find?per_page=200'), 'reler regras'));
  const semAcao = rules
    .filter((r) => !skip.has(r.body.name))
    .filter((r) => !back.data.some((b) => b.name === r.body.name && b.enabled && b.actions.some((a) => a.group === 'query matched' && a.id === connectorId)));
  if (semAcao.length) throw new Error(`regras sem a ação do Telegram: ${semAcao.map((r) => r.body.name).join(', ')}`);
  console.log(`${rules.length - skip.size} regra(s) ativas com a ação ${CONNECTOR_NAME} → ${eventsIndex}`);
}

if (process.argv[1] && import.meta.filename === process.argv[1]) {
  main().catch((e: Error) => { console.error(e.message); process.exit(1); });
}
