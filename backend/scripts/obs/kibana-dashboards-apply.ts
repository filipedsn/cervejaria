/**
 * TAP-209 — publica os dashboards de scripts/obs/kibana-dashboards.ts num ambiente.
 *
 *   dev                 → Elastic/Kibana local (deploy/observability/.env.observability)
 *   prd --confirm-prd   → PRODUÇÃO (.env.observability.prd). Só com autorização explícita.
 *   --check             → só roda as consultas nos dados reais; não grava nada (vale para PRD sem --confirm-prd)
 *
 * Passos: índice de tradução das ações (lookup) → campos dos painéis no índice de escrita atual
 * (os templates cobrem os próximos; ver rebuild-platform.mjs) → valida cada consulta ES|QL e para
 * se alguma falhar → confere a data view das buscas do Discover (kibana-discover.ts) → grava as
 * buscas ("Operação ao vivo", "ações", que os dashboards usam, e "Alertas enviados", que cria a data view
 * do índice de alertas se faltar) → grava os 5 dashboards (4 de dados e o guia) por id e lê de volta.
 *
 * Uso (em backend/): node --import ../scripts/node24-tsx-host.mjs --import tsx scripts/obs/kibana-dashboards-apply.ts dev [--check]
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BUSINESS_METRICS_MAPPINGS, FUNCTIONAL_MAPPINGS } from '../../../scripts/observability/rebuild-platform.mjs';
import { dashboards, esqlQueries, lookupDocs, LOOKUP_INDEX, type Ns } from './kibana-dashboards.js';
import { camposCitados, guiaConsultas } from './kibana-guia.js';
import { alertDataView, dataViewId, discoverFields, discoverNdjson, discoverSessions } from './kibana-discover.js';

const root = join(import.meta.dirname, '..', '..', '..');
const LOCAL_HOSTS = ['localhost', '127.0.0.1', '[::1]'];
const ENV_FILE: Record<Ns, string> = { dev: '.env.observability', prd: '.env.observability.prd' };
const DASH_ID = /^quiver-tap-(operacao|atendimento|negocio|saude|guia)-(dev|prd)$/;

export function readEnv(path: string): Record<string, string> {
  const env: Record<string, string> = {};
  if (!existsSync(path)) throw new Error(`arquivo ausente: ${path}`);
  for (const raw of readFileSync(path, 'utf8').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq < 1) continue;
    let v = line.slice(eq + 1).trim();
    if (v.length >= 2 && (v[0] === '"' || v[0] === '\'') && v.endsWith(v[0])) v = v.slice(1, -1);
    env[line.slice(0, eq).trim()] = v;
  }
  return env;
}

/** Índice de tradução das ações: modo lookup e sem réplica (Elastic de um nó só; a réplica nunca seria alocada). */
export const LOOKUP_SETTINGS = { 'index.mode': 'lookup', 'index.number_of_replicas': 0 } as const;

/** Mapeamento por bloco (attributes, metrics…): cada bloco tem `properties` com os campos, que podem ter ponto no nome. */
export type PassthroughMapping = { properties: Record<string, { properties?: Record<string, unknown> } & Record<string, unknown>> };

/** Caminhos completos dos campos (`attributes.app.caixa.esperado`), como a API _mapping/field devolve. */
export function mappingFieldPaths(mapping: PassthroughMapping): string[] {
  return Object.entries(mapping.properties).flatMap(([block, def]) => Object.keys(def.properties ?? {}).map((f) => `${block}.${f}`));
}

/** Só os campos ausentes do índice; null se não falta nenhum. Os parâmetros de cada bloco são mantidos. */
export function missingMappingProperties(mapping: PassthroughMapping, existing: Set<string>): PassthroughMapping | null {
  const out: PassthroughMapping = { properties: {} };
  for (const [block, def] of Object.entries(mapping.properties)) {
    const fields = Object.entries(def.properties ?? {}).filter(([f]) => !existing.has(`${block}.${f}`));
    if (fields.length) out.properties[block] = { ...def, properties: Object.fromEntries(fields) };
  }
  return Object.keys(out.properties).length ? out : null;
}

/** DEV e PRD nunca se cruzam: DEV exige host local; PRD exige host remoto. */
export function assertTargetHosts(ns: Ns, urls: string[]): void {
  for (const u of urls) {
    const local = LOCAL_HOSTS.includes(new URL(u).hostname);
    if (ns === 'dev' && !local) throw new Error('DEV: Elastic/Kibana precisam ser locais');
    if (ns === 'prd' && local) throw new Error('PRD: URL aponta para host local; recusado para não cruzar DEV e PRD');
  }
}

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
  // Mensagens de erro podem trazer a URL; nunca mostrar o host.
  const scrub = (s: string) => s.split(es).join(`<es-${ns}>`).split(kb).join(`<kibana-${ns}>`);
  const call = async (base: string, method: string, path: string, body?: unknown, ndjson = false) => {
    const headers: Record<string, string> = { authorization: auth, 'kbn-xsrf': 'true', 'elastic-api-version': '2023-10-31' };
    if (body !== undefined) headers['content-type'] = ndjson ? 'application/x-ndjson' : 'application/json';
    const r = await fetch(base + path, { method, headers, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body) });
    return { status: r.status, text: scrub(await r.text()) };
  };
  const ok = (r: { status: number; text: string }, what: string) => { if (r.status >= 300) throw new Error(`${what}: ${r.status} ${r.text.slice(0, 300)}`); };

  if (!check) {
    if ((await call(es, 'GET', `/${LOOKUP_INDEX}`)).status === 404) {
      ok(await call(es, 'PUT', `/${LOOKUP_INDEX}`, { settings: LOOKUP_SETTINGS, mappings: { properties: { acao: { type: 'keyword' }, descricao: { type: 'keyword' } } } }), 'criar lookup');
      console.log(`criado ${LOOKUP_INDEX}`);
    } else {
      // Índice criado antes com a réplica padrão: num nó só ela nunca é alocada e deixa o cluster amarelo.
      ok(await call(es, 'PUT', `/${LOOKUP_INDEX}/_settings`, { 'index.number_of_replicas': LOOKUP_SETTINGS['index.number_of_replicas'] }), 'lookup sem réplica');
    }
    const docs = lookupDocs();
    const bulk = docs.map((d) => `${JSON.stringify({ index: { _id: d.acao } })}\n${JSON.stringify(d)}`).join('\n') + '\n';
    const b = await call(es, 'POST', `/${LOOKUP_INDEX}/_bulk?refresh=true`, bulk, true);
    ok(b, 'carregar lookup');
    if (JSON.parse(b.text).errors) throw new Error('carregar lookup: documentos com erro');
    console.log(`${LOOKUP_INDEX}: ${docs.length} ações`);
    // Os templates só valem no próximo índice; o de escrita atual recebe agora só os campos que
    // ainda não tem (aditivo). Campo já gravado com outro tipo fica como está: o Elastic não muda
    // tipo de campo existente, e os índices anteriores não recebem mais documentos.
    const ensureFields = async (stream: string, mapping: PassthroughMapping, what: string) => {
      const ds = await call(es, 'GET', `/_data_stream/${stream}`);
      ok(ds, `ler ${stream}`);
      const writeIndex = JSON.parse(ds.text).data_streams?.[0]?.indices?.at(-1)?.index_name as string | undefined;
      if (!writeIndex) throw new Error(`${what}: índice de escrita de ${stream} não encontrado`);
      const has = await call(es, 'GET', `/${writeIndex}/_mapping/field/${mappingFieldPaths(mapping).join(',')}`);
      ok(has, `ler campos de ${writeIndex}`);
      const existing = new Set(Object.keys(JSON.parse(has.text)[writeIndex]?.mappings ?? {}));
      const missing = missingMappingProperties(mapping, existing);
      if (!missing) { console.log(`${what}: nada a acrescentar em ${stream}`); return; }
      ok(await call(es, 'PUT', `/${stream}/_mapping?write_index_only=true`, missing), what);
      console.log(`${what}: ${mappingFieldPaths(missing).join(', ')} em ${writeIndex}`);
    };
    await ensureFields(`metrics-generic.otel-${ns}`, BUSINESS_METRICS_MAPPINGS, 'campos das métricas de negócio');
    await ensureFields(`logs-functional.otel-${ns}`, { properties: { attributes: FUNCTIONAL_MAPPINGS.properties.attributes } }, 'campos da trilha');
  }

  const all = dashboards(ns);
  const now = Date.now();
  const params = [{ _tstart: new Date(now - 7 * 864e5).toISOString() }, { _tend: new Date(now).toISOString() }];
  let falhas = 0;
  for (const d of all) {
    for (const { titulo, query } of esqlQueries(d.body)) {
      const r = await call(es, 'POST', '/_query', { query, ...(query.includes('?_t') ? { params } : {}) });
      if (r.status !== 200) { falhas++; console.log(`FALHA ${d.id} · ${titulo}: ${r.text.slice(0, 300)}`); }
      else console.log(`ok ${d.id} · ${titulo}: ${(JSON.parse(r.text) as { values: unknown[] }).values.length} linha(s)`);
    }
  }
  // Receitas do guia: as consultas com COLE-AQUI precisam ser válidas (0 linhas é o esperado).
  for (const [nome, query] of Object.entries(guiaConsultas(ns))) {
    const r = await call(es, 'POST', '/_query', { query });
    if (r.status !== 200) { falhas++; console.log(`FALHA guia · receita ${nome}: ${r.text.slice(0, 300)}`); } else console.log(`ok guia · receita ${nome}`);
  }
  if (falhas) throw new Error(`${falhas} consulta(s) com falha; nenhum dashboard gravado`);
  // Campos que o guia explica fora da trilha: avisa se algum ainda não existe no índice.
  const porIndice = new Map<string, string[]>();
  for (const c of camposCitados(ns)) porIndice.set(c.index, [...(porIndice.get(c.index) ?? []), c.field]);
  for (const [index, fields] of porIndice) {
    const fc = JSON.parse((await call(es, 'GET', `/${index}/_field_caps?fields=${fields.join(',')}`)).text) as { fields?: Record<string, unknown> };
    const faltam = fields.filter((f) => !fc.fields?.[f]);
    console.log(`guia · campos de ${index}: ${faltam.length ? `AVISO, ainda sem dado: ${faltam.join(', ')}` : 'todos existem'}`);
  }

  // Buscas do Discover: a data view precisa existir; coluna sem dado ainda só avisa (o rótulo vem do dicionário).
  const dv = await call(kb, 'GET', `/api/data_views/data_view/${dataViewId(ns)}`);
  if (dv.status !== 200) throw new Error(`data view ${dataViewId(ns)} ausente (rode functional-dictionary.ts kibana${ns === 'prd' ? ' prd' : ''}); nenhuma busca gravada`);
  const caps = JSON.parse((await call(es, 'GET', `/logs-functional.otel-${ns}/_field_caps?fields=*`)).text) as { fields?: Record<string, unknown> };
  const semDado = discoverFields(ns).filter((f) => !caps.fields?.[f]);
  console.log(`buscas do Discover: ${discoverSessions(ns).map((s) => s.id).join(', ')}${semDado.length ? ` · colunas ainda sem dado: ${semDado.join(', ')}` : ' · todas as colunas com dado'}`);
  if (check) { console.log('--check: consultas válidas; nada gravado'); return; }

  // Data view da busca "Alertas enviados" (índice do poller); só cria se faltar, com id fixo.
  const adv = alertDataView(ns);
  if ((await call(kb, 'GET', `/api/data_views/data_view/${adv.id}`)).status === 404) {
    ok(await call(kb, 'POST', '/api/data_views/data_view', { data_view: adv }), `criar data view ${adv.id}`);
    console.log(`criada data view ${adv.id}`);
  }

  const form = new FormData();
  form.append('file', new Blob([discoverNdjson(ns)], { type: 'application/ndjson' }), 'discover.ndjson');
  const imp = await fetch(`${kb}/api/saved_objects/_import?overwrite=true`, { method: 'POST', headers: { authorization: auth, 'kbn-xsrf': 'true' }, body: form });
  const impText = scrub(await imp.text());
  if (imp.status >= 300 || !(JSON.parse(impText) as { success?: boolean }).success) throw new Error(`gravar buscas do Discover: ${imp.status} ${impText.slice(0, 300)}`);
  for (const s of discoverSessions(ns)) {
    const back = JSON.parse((await call(kb, 'GET', `/api/saved_objects/search/${s.id}`)).text) as { attributes: { title: string; tabs: unknown[] } };
    console.log(`gravada ${s.id} · "${back.attributes.title}" · ${back.attributes.tabs.length} aba(s)`);
  }

  for (const d of all) {
    if (!DASH_ID.test(d.id) || !d.id.endsWith(`-${ns}`)) throw new Error(`id inesperado ${d.id}`);
    ok(await call(kb, 'PUT', `/api/dashboards/${d.id}`, d.body), `gravar ${d.id}`);
    const back = JSON.parse((await call(kb, 'GET', `/api/dashboards/${d.id}`)).text) as { data: { title: string; panels: unknown[] } };
    console.log(`gravado ${d.id} · "${back.data.title}" · ${back.data.panels.length} painéis`);
  }
}

if (process.argv[1] && import.meta.filename === process.argv[1]) {
  main().catch((e: Error) => { console.error(e.message); process.exit(1); });
}
