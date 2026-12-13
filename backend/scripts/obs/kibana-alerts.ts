/**
 * TAP-209 — catálogo dos alertas do Kibana (fonte única) e das ações que levam cada um ao Telegram.
 *
 * Caminho de uma notificação: regra `.es-query` → conector `.index` "quiver-tap-alert-index" →
 * índice `quiver-tap-alert-events` → poller (backend/src/lib/kibana-alert-poller.ts) → Telegram.
 * Regra sem a ação `.index` nunca chega ao Telegram; o teste kibana-alerts.test.ts barra isso.
 *
 * - Regras mantidas como estavam continuam em deploy/observability/kibana-alert-*.json (KEPT_RULE_FILES).
 * - Regras novas ou refeitas são geradas aqui, por ambiente, para poderem ser testadas no DEV.
 * - RETIRED_RULES são apagadas pelo kibana-alerts-apply.ts.
 * - Severidade, título e textos do Telegram ficam em backend/src/lib/observability-alert-copy.ts;
 *   a mensagem de "recuperado" só existe para crítico/alto que não seja evento.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { resolveAlertCopy, hasExplicitAlertCopy } from '../../src/lib/observability-alert-copy.js';

export type Ns = 'dev' | 'prd';

export type RuleBody = {
  name: string;
  tags: string[];
  rule_type_id: '.es-query';
  consumer: 'stackAlerts';
  schedule: { interval: string };
  enabled: boolean;
  params: Record<string, unknown>;
  actions: RuleAction[];
};

export type RuleAction = {
  group: 'query matched' | 'recovered';
  id: string;
  params: { documents: Record<string, string>[] };
  frequency: { summary: false; notify_when: 'onActionGroupChange' | 'onActiveAlert'; throttle: null };
};

export type AlertRule = {
  body: Omit<RuleBody, 'actions'>;
  /** O índice só existe depois que a coleta nova chegar ao ambiente (ex.: rede do VPS). */
  needsIndex?: string;
  /** Campos que a consulta ES|QL lê e que o índice de escrita precisa ter mapeados. */
  fields?: { index: string; field: string; type: string }[];
};

export const CONNECTOR_NAME = 'quiver-tap-alert-index';
/** Mesmos nomes que o analista de suporte e o poller de cada ambiente usam. */
export const ALERT_EVENTS_INDEX: Record<Ns, string> = { dev: 'quiver-tap-alert-events-dev', prd: 'quiver-tap-alert-events' };
/** Mapeamento do índice de eventos (setup-alert-email.ps1) + alertId e rows (TAP-209). */
export const ALERT_EVENTS_MAPPINGS = {
  properties: {
    '@timestamp': { type: 'date' },
    ruleId: { type: 'keyword' },
    ruleName: { type: 'keyword' },
    environment: { type: 'keyword' },
    alertState: { type: 'keyword' },
    alertId: { type: 'keyword' },
    reason: { type: 'text' },
    viewInAppUrl: { type: 'keyword' },
    // JSON das linhas do ES|QL: só para o poller ler, não para busca.
    rows: { type: 'text', index: false },
    processed: { type: 'boolean' },
    processedAt: { type: 'date' },
    // Gravado pelo poller: sent | dry-run | deduped | not-sent | abandoned | heartbeat.
    delivery: { type: 'keyword' },
  },
};
export const HEARTBEAT_RULE = (ns: Ns) => `quiver-tap-monitoramento-ativo-${ns}`;

/** Regras que não funcionavam ou só faziam barulho (proposta aprovada em 2026-12-04). */
export const RETIRED_RULES = [
  'quiver-tap-ui-negocio-prd',
  'quiver-tap-ui-negocio-dev',
  'quiver-tap-ui-error-prd',
  'quiver-tap-slo-availability-burn-prd',
  'quiver-tap-slo-transacao-failure-rate-prd',
  'quiver-tap-slo-cozinha-slow-prd',
  'quiver-tap-es-cluster-not-green',
  'quiver-tap-401-surge-prd',
  'quiver-tap-401-surge-dev',
  'probe-esql-row-dev',
];

/** Regras que seguem iguais; o arquivo é a definição. */
export const KEPT_RULE_FILES: Record<Ns, string[]> = {
  prd: [
    'kibana-alert-telemetry-gap-prd.json',
    'kibana-alert-postgres-tcp-down-prd.json',
    'kibana-alert-disk-high-prd.json',
    'kibana-alert-ssh-bruteforce-prd.json',
    'kibana-alert-ssh-login-prd.json',
    'kibana-alert-nginx-5xx-surge-prd.json',
    'kibana-alert-container-restart-prd.json',
    'kibana-alert-backup-failed-prd.json',
    'kibana-alert-backup-missing-prd.json',
    'kibana-alert-analyst-heartbeat-missing-prd.json',
    'kibana-alert-eventloop-prd.json',
    'kibana-alert-5xx-rate-prd.json',
    'kibana-alert-transacao-failure-prd.json',
    'kibana-alert-api-latency-p95-prd.json',
  ],
  dev: [
    'kibana-alert-public-ready-down-dev.json',
    'kibana-alert-postgres-tcp-down-dev.json',
    'kibana-alert-eventloop-dev.json',
  ],
};

const ENV_TAG: Record<Ns, string> = { dev: 'development', prd: 'production' };
const HOST_METRICS = 'metrics-hostmetricsreceiver.otel-infra*';
const HTTPCHECK = 'metrics-httpcheckreceiver.otel-infra*';
const trail = (ns: Ns) => `logs-functional.otel-${ns}`;
const audit = (ns: Ns) => `logs-audit*.otel-${ns}`;
/** Diferença de caixa (R$, soma das formas de pagamento) que vira alerta. */
const CAIXA_TOLERANCIA = 50;
/** Campos do fechamento que as regras de caixa leem; sem eles no índice o ES|QL recusa a consulta. */
const CAIXA_FIELDS = (t: string) => [
  { index: t, field: 'attributes.app.caixa.divergencia', type: 'float' },
  { index: t, field: 'attributes.app.caixa.esperado', type: 'float' },
  { index: t, field: 'attributes.app.caixa.contado', type: 'float' },
  { index: t, field: 'attributes.app.caixa.sem_contagem', type: 'boolean' },
];

/** Ações da equipe na mesma noite da semana passada para o bar contar como "costuma operar hoje". */
const BAR_PARADO_MIN_ACOES = 20;

/**
 * Bar parado: sem nenhuma ação da equipe há 45 min, entre 18h45 e 22h (horário de Brasília), num dia da
 * semana em que a equipe trabalhou nessa mesma faixa 7 dias antes e sem o caixa já fechado hoje.
 *
 * - Só conta ação aceita da equipe. O portal do cliente não prova que o bar está operando: em 12/12/2026
 *   uma consulta recusada no portal rearmou o alerta de um bar fechado.
 * - "Hoje" começa às 5h: o fechamento depois da meia-noite é do turno anterior.
 * - Caixa fechado = toda sessão em uso hoje foi fechada (o caixa é por ponto de venda). Receber conta
 *   pendente traz a sessão de outro dia, por isso só abrir caixa e abrir comanda contam como uso.
 *
 * `agora` existe para testar a consulta num instante passado.
 */
export function barParadoEsql(index: string, agora = 'NOW()'): string {
  return `SET time_zone = "America/Sao_Paulo";
    FROM ${index}
    | WHERE empresa.name IS NOT NULL AND http.response.status_code < 400 AND NOT STARTS_WITH(app.action.name, "portal.")
    | EVAL agora = ${agora}
    | EVAL escrita = http.request.method != "GET", minuto = DATE_EXTRACT("hour_of_day", @timestamp) * 60 + DATE_EXTRACT("minute_of_hour", @timestamp), turno = DATE_TRUNC(1 day, agora) + 5 hours, semana_passada = DATE_TRUNC(1 day, @timestamp) == DATE_TRUNC(1 day, agora - 7 days)
    | STATS recentes = COUNT(*) WHERE @timestamp >= agora - 45 minutes, acoes_semana_passada = COUNT(*) WHERE escrita AND semana_passada AND minuto >= 1125 AND minuto <= 1320, caixas_em_uso = COUNT_DISTINCT(app.entity.caixa_sessao) WHERE @timestamp >= turno AND app.action.name IN ("caixa.abrir", "caixa.fechar", "comanda.abrir"), caixas_fechados = COUNT_DISTINCT(app.entity.caixa_sessao) WHERE @timestamp >= turno AND app.action.name == "caixa.fechar", ultimo = MAX(@timestamp), agora = MAX(agora) BY bar = empresa.name
    | EVAL minuto_agora = DATE_EXTRACT("hour_of_day", agora) * 60 + DATE_EXTRACT("minute_of_hour", agora)
    | WHERE minuto_agora >= 1125 AND minuto_agora <= 1320 AND recentes == 0 AND acoes_semana_passada >= ${BAR_PARADO_MIN_ACOES} AND NOT (caixas_fechados > 0 AND caixas_fechados >= caixas_em_uso)
    | KEEP bar, acoes_semana_passada, ultimo`;
}

type EsqlOpts = { name: string; ns: Ns; tags: string[]; every: string; window: [number, 'm' | 'h' | 'd']; esql: string; perRow?: boolean; size?: number };

/** ES|QL: dispara quando a consulta devolve linhas. `perRow` cria um alerta por linha (bar, ação…). */
function esqlRule(o: EsqlOpts): Omit<RuleBody, 'actions'> {
  return {
    name: `quiver-tap-${o.name}-${o.ns}`,
    tags: ['quiver-tap', 'observability', ENV_TAG[o.ns], 'TAP-209', ...o.tags],
    rule_type_id: '.es-query',
    consumer: 'stackAlerts',
    schedule: { interval: o.every },
    enabled: true,
    params: {
      searchType: 'esqlQuery',
      esqlQuery: { esql: o.esql.replace(/\s*\n\s*/g, ' ').trim() },
      timeField: '@timestamp',
      timeWindowSize: o.window[0],
      timeWindowUnit: o.window[1],
      size: o.size ?? 20,
      thresholdComparator: '>',
      threshold: [0],
      groupBy: o.perRow ? 'row' : 'all',
    },
  };
}

type DslOpts = { name: string; ns: Ns; tags: string[]; every: string; window: [number, 'm' | 'h']; index: string; query: unknown; comparator: '>' | '<'; threshold: number };

function dslRule(o: DslOpts): Omit<RuleBody, 'actions'> {
  return {
    name: `quiver-tap-${o.name}-${o.ns}`,
    tags: ['quiver-tap', 'observability', ENV_TAG[o.ns], 'TAP-209', ...o.tags],
    rule_type_id: '.es-query',
    consumer: 'stackAlerts',
    schedule: { interval: o.every },
    enabled: true,
    params: {
      index: [o.index],
      timeField: '@timestamp',
      esQuery: JSON.stringify({ query: o.query }),
      size: 10,
      timeWindowSize: o.window[0],
      timeWindowUnit: o.window[1],
      thresholdComparator: o.comparator,
      threshold: [o.threshold],
      aggType: 'count',
      groupBy: 'all',
      searchType: 'esQuery',
    },
  };
}

/**
 * Health check: só avisa com 5 checagens seguidas falhando (~5 min). O restart do deploy derruba a
 * API por 2–3 min (04/12/2026: 4 mensagens em 90 s) e não deve chegar ao Telegram.
 */
const READY_CHECKS = 5;
const failedCheck = `CASE(attributes.error.message IS NOT NULL, 1, attributes.http.status_code IS NOT NULL AND attributes.http.status_code != 200, 1, 0)`;
function readyDown(ns: Ns, name: string, urlPattern: string, tags: string[]) {
  return esqlRule({
    name, ns, tags: ['healthcheck', ...tags], every: '1m', window: [READY_CHECKS + 1, 'm'],
    esql: `FROM ${HTTPCHECK}
      | WHERE attributes.http.url LIKE "${urlPattern}"
      | EVAL falhou = ${failedCheck}
      | STATS falhou = MAX(falhou), erro = MAX(attributes.error.message) BY minuto = DATE_TRUNC(1 minute, @timestamp)
      | STATS checagens = COUNT(*), falhas = SUM(falhou), erro = MAX(erro)
      | WHERE checagens >= ${READY_CHECKS} AND falhas == checagens`,
  });
}

/**
 * Site público fora com a API de pé: o problema é nginx/Cloudflare. Com a API fora, só a regra da
 * API avisa (antes saíam as duas para a mesma queda).
 */
function publicDown(ns: Ns, publicPattern: string, apiPattern: string) {
  return esqlRule({
    name: 'public-ready-down', ns, tags: ['healthcheck', 'outside-in'], every: '1m', window: [READY_CHECKS + 1, 'm'],
    esql: `FROM ${HTTPCHECK}
      | WHERE attributes.http.url LIKE "${publicPattern}" OR attributes.http.url LIKE "${apiPattern}"
      | EVAL alvo = CASE(attributes.http.url LIKE "${apiPattern}", "api", "site"), falhou = ${failedCheck}
      | STATS falhou = MAX(falhou), erro = MAX(attributes.error.message) BY minuto = DATE_TRUNC(1 minute, @timestamp), alvo
      | STATS checagens = SUM(CASE(alvo == "site", 1, 0)), falhas = SUM(CASE(alvo == "site", falhou, 0)), api_falhas = SUM(CASE(alvo == "api", falhou, 0)), api_checagens = SUM(CASE(alvo == "api", 1, 0)), erro = MAX(erro)
      | WHERE checagens >= ${READY_CHECKS} AND falhas == checagens AND api_falhas < api_checagens
      | KEEP checagens, falhas, erro`,
  });
}

function backupJob(ns: Ns, job: string, label: string): AlertRule[] {
  const filter = (status: string) => ({ bool: { filter: [{ term: { 'attributes.job': job } }, { term: { 'attributes.status': status } }] } });
  return [
    { body: dslRule({ name: `backup-${label}-failed`, ns, tags: ['infra', 'backup'], every: '5m', window: [26, 'h'], index: 'logs-backup_status.otel-infra*', query: filter('failed'), comparator: '>', threshold: 0 }) },
    { body: dslRule({ name: `backup-${label}-missing`, ns, tags: ['infra', 'backup'], every: '15m', window: [26, 'h'], index: 'logs-backup_status.otel-infra*', query: filter('ok'), comparator: '<', threshold: 1 }) },
  ];
}

/** Regras novas ou refeitas, por ambiente. */
export function generatedRules(ns: Ns): AlertRule[] {
  const t = trail(ns);
  const rules: AlertRule[] = [];
  const add = (body: Omit<RuleBody, 'actions'>, extra: Omit<AlertRule, 'body'> = {}) => rules.push({ body, ...extra });

  // --- Saúde da aplicação (health check tradicional) ---
  if (ns === 'prd') {
    add(readyDown(ns, 'api-ready-down', '*3001/api/ready*', []));
    add(publicDown(ns, '*tap.quivercloud.com.br/api/ready*', '*3001/api/ready*'));
  } else {
    add(readyDown(ns, 'api-ready-down', '*3002/api/ready*', []));
  }

  // --- Saúde do VPS ---
  add(esqlRule({
    name: 'cpu-alta', ns, tags: ['infra', 'vps'], every: '5m', window: [10, 'm'],
    esql: `FROM ${HOST_METRICS}
      | WHERE system.cpu.utilization IS NOT NULL AND attributes.state == "idle"
      | STATS ocioso = AVG(system.cpu.utilization), amostras = COUNT(*)
      | EVAL uso_pct = ROUND((1 - ocioso) * 100)
      | WHERE amostras >= 5 AND uso_pct > 85
      | KEEP uso_pct`,
  }));
  add(esqlRule({
    name: 'memoria-alta', ns, tags: ['infra', 'vps'], every: '5m', window: [10, 'm'],
    esql: `FROM ${HOST_METRICS}
      | WHERE system.memory.utilization IS NOT NULL AND attributes.state == "used"
      | STATS usada = AVG(system.memory.utilization), amostras = COUNT(*)
      | EVAL uso_pct = ROUND(usada * 100)
      | WHERE amostras >= 5 AND uso_pct > 90
      | KEEP uso_pct`,
  }));
  if (ns === 'prd') {
    // deploy/tap-quiver/host-net.sh (cron a cada minuto) → filelog/host_net no collector.
    add(esqlRule({
      name: 'rede-alta', ns, tags: ['infra', 'vps'], every: '5m', window: [10, 'm'],
      esql: `FROM logs-host_net.otel-infra*
        | STATS entrada = AVG(attributes.rx_bps), saida = AVG(attributes.tx_bps), amostras = COUNT(*)
        | EVAL entrada_mbps = ROUND(entrada * 8 / 1000000, 1), saida_mbps = ROUND(saida * 8 / 1000000, 1)
        | WHERE amostras >= 5 AND (entrada_mbps > 50 OR saida_mbps > 50)
        | KEEP entrada_mbps, saida_mbps`,
    }), { needsIndex: 'logs-host_net.otel-infra*' });
    rules.push(...backupJob(ns, 'uploads_backup', 'uploads'));
    // deploy/tap-quiver/backup-elastic-snapshots.sh: cópia dos snapshots do Elastic para fora do VPS.
    rules.push(...backupJob(ns, 'elastic_snapshot_offsite', 'elastic'));
  }

  // --- Erros técnicos e funcionais (trilha) ---
  add(esqlRule({
    name: 'acao-5xx', ns, tags: ['functional'], every: '1m', window: [10, 'm'], perRow: true,
    esql: `FROM ${t}
      | WHERE http.response.status_code >= 500
      | STATS vezes = COUNT(*), pessoas = COUNT_DISTINCT(user.id), erro = MAX(app.erro.tipo), exemplo = MAX(app.summary), ultimo = MAX(@timestamp) BY acao = app.action.name, bar = empresa.name
      | LIMIT 20`,
  }));
  add(esqlRule({
    name: 'recusa-em-serie', ns, tags: ['functional'], every: '5m', window: [15, 'm'], perRow: true,
    esql: `FROM ${t}
      | WHERE app.action.result == "rejected" AND http.request.method != "GET" AND http.response.status_code != 401 AND http.response.status_code != 429
      | STATS vezes = COUNT(*), pessoas = COUNT_DISTINCT(user.id), exemplo = MAX(app.summary), ultimo = MAX(@timestamp) BY acao = app.action.name, bar = empresa.name, motivo = app.erro.tipo
      | WHERE vezes >= 5 AND pessoas >= 2
      | LIMIT 20`,
  }));
  add(esqlRule({
    name: 'ui-error-surge', ns, tags: ['functional'], every: '5m', window: [10, 'm'],
    esql: `FROM ${audit(ns)}
      | WHERE event.action == "ui.error" AND (metadata.handled == false OR metadata.kind IN ("network", "api_server", "ui_bug"))
      | EVAL quem = COALESCE(user.id, session.id, client.address)
      | STATS erros = COUNT(*), pessoas = COUNT_DISTINCT(quem), bares = COUNT_DISTINCT(cervejaria.slug)
      | WHERE pessoas >= 3`,
  }), { fields: [{ index: `logs-audit.otel-${ns}`, field: 'attributes.metadata.kind', type: 'keyword' }, { index: `logs-audit.otel-${ns}`, field: 'attributes.metadata.handled', type: 'boolean' }, { index: `logs-audit.otel-${ns}`, field: 'attributes.session.id', type: 'keyword' }] });
  add(esqlRule({
    name: 'login-recusado', ns, tags: ['security'], every: '5m', window: [10, 'm'],
    esql: `FROM ${audit(ns)}
      | WHERE http.response.status_code == 401 AND NOT (COALESCE(http.route, "") LIKE "/api/public*")
      | STATS recusas = COUNT(*), ips = COUNT_DISTINCT(client.address), ultimo = MAX(@timestamp)
      | WHERE recusas >= 10`,
  }));
  add(esqlRule({
    name: 'trilha-parou', ns, tags: ['functional'], every: '10m', window: [30, 'm'],
    // Escritas na API (auditoria) e nenhuma vira trilha: a coleta da trilha quebrou. Só escritas: as
    // consultas automáticas passam pelo portão de polling da trilha e, num horário calmo, a conta dava
    // zero sem haver problema (falso positivo em 05/12/2026 07:15).
    esql: `FROM ${audit(ns)}, ${t} METADATA _index
      | WHERE http.request.method IS NOT NULL AND http.request.method != "GET" AND NOT (COALESCE(http.route, "") LIKE "/api/audit*")
      | EVAL trilha = CASE(_index LIKE "*functional*", 1, 0)
      | STATS total = COUNT(*), trilha = SUM(trilha)
      | WHERE trilha == 0 AND total >= 5`,
  }));

  // --- Operação dos bares ---
  add(esqlRule({ name: 'bar-parado', ns, tags: ['business'], every: '5m', window: [8, 'd'], perRow: true, esql: barParadoEsql(t) }));
  add(esqlRule({
    name: 'cozinha-atrasada', ns, tags: ['business'], every: '5m', window: [30, 'm'], perRow: true,
    // TO_DOUBLE: índices antigos podem ter o campo com outro tipo numérico (mapeamento dinâmico antes do
    // template); sem a conversão o ES|QL recusa o campo ambíguo e a regra para de avaliar.
    esql: `FROM ${t}
      | EVAL minutos = TO_DOUBLE(app.pedido.tempo_preparo_min)
      | WHERE minutos > 25
      | EVAL setor = CASE(app.action.name LIKE "bar.*", "bar", "cozinha")
      | STATS pedidos = COUNT(*), pior_min = MAX(minutos), media_min = ROUND(AVG(minutos)) BY bar = empresa.name, setor
      | WHERE pedidos >= 3`,
  }), { fields: [{ index: t, field: 'attributes.app.pedido.tempo_preparo_min', type: 'long' }] });
  add(esqlRule({
    name: 'caixa-movimento', ns, tags: ['business'], every: '1m', window: [15, 'm'], perRow: true,
    // Fechamento com diferença ou sem contagem vai só pela regra caixa-divergencia (antes o mesmo
    // fechamento gerava duas mensagens).
    esql: `FROM ${t}
      | WHERE app.action.name IN ("caixa.abrir", "caixa.fechar") AND app.action.result == "accepted"
      | EVAL dif = COALESCE(TO_DOUBLE(app.caixa.divergencia), 0), sem_contagem = COALESCE(app.caixa.sem_contagem, false)
      | WHERE app.action.name == "caixa.abrir" OR (dif <= ${CAIXA_TOLERANCIA} AND sem_contagem == false)
      | STATS quando = MAX(@timestamp), resumo = MAX(app.summary) BY acao = app.action.name, sessao = app.entity.caixa_sessao, bar = empresa.name
      | LIMIT 50`,
  }), { fields: CAIXA_FIELDS(t) });
  add(esqlRule({
    name: 'caixa-esquecido', ns, tags: ['business'], every: '30m', window: [7, 'd'], perRow: true,
    esql: `FROM ${t}
      | WHERE app.action.name IN ("caixa.abrir", "caixa.fechar") AND app.action.result == "accepted"
      | EVAL abriu = CASE(app.action.name == "caixa.abrir", @timestamp, null), fechou = CASE(app.action.name == "caixa.fechar", 1, 0)
      | STATS aberto_em = MAX(abriu), fechamentos = SUM(fechou) BY sessao = app.entity.caixa_sessao, bar = empresa.name
      | WHERE aberto_em IS NOT NULL AND fechamentos == 0 AND aberto_em < NOW() - 16 hours
      | EVAL horas = DATE_DIFF("hour", aberto_em, NOW())
      | KEEP sessao, bar, aberto_em, horas`,
  }));
  add(esqlRule({
    name: 'caixa-divergencia', ns, tags: ['business'], every: '5m', window: [30, 'm'], perRow: true,
    // TO_DOUBLE: em PRD o índice de 2026-12-04 tem float e o de 2026-12-05 tem long (o template ainda não
    // tinha o campo); sem a conversão a regra falha com "ambiguities". sem_contagem: os quatro valores
    // contados zerados (os dois casos reais de 04–05/12) são outro fato e outra mensagem.
    esql: `FROM ${t}
      | WHERE app.action.name == "caixa.fechar" AND app.action.result == "accepted"
      | EVAL dif = COALESCE(TO_DOUBLE(app.caixa.divergencia), 0), sem = COALESCE(app.caixa.sem_contagem, false)
      | WHERE dif > ${CAIXA_TOLERANCIA} OR sem == true
      | STATS diferenca = MAX(dif), esperado = MAX(TO_DOUBLE(app.caixa.esperado)), contado = MAX(TO_DOUBLE(app.caixa.contado)), sem_contagem = MAX(CASE(sem, 1, 0)), fechado_em = MAX(@timestamp) BY sessao = app.entity.caixa_sessao, bar = empresa.name`,
  }), { fields: CAIXA_FIELDS(t) });

  // --- Monitoramento ativo: batimento de hora em hora + números do resumo diário ---
  // As métricas do host garantem uma linha mesmo sem movimento (bar/acao nulos).
  add(esqlRule({
    name: 'monitoramento-ativo', ns, tags: ['heartbeat'], every: '1h', window: [24, 'h'], size: 300,
    // escritas: o que o bar fez (comandas, vendas, caixa); as consultas automáticas das telas ficam em
    // acoes e não entram no resumo como "ações". Recusa de sessão expirada (401) não conta como recusa.
    esql: `FROM ${t}, ${HOST_METRICS}
      | EVAL escrita = CASE(app.action.name IS NOT NULL AND http.request.method != "GET", 1, 0), recusa = CASE(app.action.result == "rejected" AND http.response.status_code != 401, 1, 0)
      | STATS acoes = COUNT(app.action.name), escritas = SUM(escrita), recusadas = SUM(recusa), erros_servidor = SUM(CASE(http.response.status_code >= 500, 1, 0)) BY acao = app.action.name, bar = empresa.name
      | SORT escritas DESC, acoes DESC
      | LIMIT 300`,
  }));
  return rules;
}

/** Severidade e tipo vêm do catálogo de textos do Telegram (uma fonte só). */
export function wantsRecovered(ruleName: string): boolean {
  const copy = resolveAlertCopy(ruleName);
  return (copy.severity === 'critical' || copy.severity === 'high') && !copy.kind;
}

export function ruleActions(ruleName: string, ns: Ns, connectorId: string, esql: boolean): RuleAction[] {
  const heartbeat = resolveAlertCopy(ruleName).kind === 'heartbeat';
  const doc = (alertState: string): Record<string, string> => ({
    ruleId: '{{rule.id}}',
    ruleName: '{{rule.name}}',
    environment: ns,
    alertState,
    alertId: '{{alert.id}}',
    reason: '{{context.message}}',
    viewInAppUrl: '{{context.link}}',
    '@timestamp': '{{date}}',
    // ES|QL: a(s) linha(s) que dispararam, em JSON (bar, ação, contagens…). O poller monta a mensagem com elas.
    ...(esql && alertState === 'active' ? { rows: '{{context.hits}}' } : {}),
  });
  const freq = (notify: 'onActionGroupChange' | 'onActiveAlert') => ({ summary: false as const, notify_when: notify, throttle: null });
  const actions: RuleAction[] = [
    { group: 'query matched', id: connectorId, params: { documents: [doc('active')] }, frequency: freq(heartbeat ? 'onActiveAlert' : 'onActionGroupChange') },
  ];
  if (wantsRecovered(ruleName)) {
    actions.push({ group: 'recovered', id: connectorId, params: { documents: [doc('recovered')] }, frequency: freq('onActionGroupChange') });
  }
  return actions;
}

export function loadKeptRules(ns: Ns, root: string): AlertRule[] {
  return KEPT_RULE_FILES[ns].map((file) => {
    const raw = JSON.parse(readFileSync(join(root, 'deploy', 'observability', file), 'utf8')) as RuleBody & { notify_when?: string };
    const { actions: _a, notify_when: _n, ...body } = raw;
    return { body };
  });
}

/** Todas as regras de um ambiente, com as ações já montadas. */
export function alertRules(ns: Ns, root: string, connectorId: string): (AlertRule & { body: RuleBody })[] {
  return [...loadKeptRules(ns, root), ...generatedRules(ns)].map((rule) => {
    const esql = rule.body.params.searchType === 'esqlQuery';
    return { ...rule, body: { ...rule.body, actions: ruleActions(rule.body.name, ns, connectorId, esql) } };
  });
}

export { hasExplicitAlertCopy };
