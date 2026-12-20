/**
 * TAP-209 — dashboards do Kibana da observabilidade nova: Operação, Investigar um atendimento,
 * Negócio e Saúde da plataforma. Gera os corpos da API de dashboards do Kibana 9.4+ para um ambiente.
 * Painéis em ES|QL inline; a tradução das ações vem por LOOKUP JOIN no índice quiver-tap-acoes-lookup,
 * preenchido a partir de ACTION_LABELS. Campos que só aparecem com certos eventos estão nos templates
 * de índice (scripts/observability/rebuild-platform.mjs), senão o painel quebra.
 *
 * Aplicar: scripts/obs/kibana-dashboards-apply.ts.
 */
import { ACTION_LABELS, FIELD_DICTIONARY } from '../../src/lib/functional/field-dictionary.js';
import { secaoCamposOutras, secaoCamposTrilha, secaoFontes, secaoIds, secaoIntro, secaoReceitas } from './kibana-guia.js';

export type Ns = 'dev' | 'prd';
export const LOOKUP_INDEX = 'quiver-tap-acoes-lookup';

/** Uma linha por ação: código (attributes.app.action.name) e tradução. */
export function lookupDocs(): Array<{ acao: string; descricao: string }> {
  return Object.entries(ACTION_LABELS).map(([acao, descricao]) => ({ acao, descricao }));
}

type Panel = Record<string, unknown>;
const TS = 'BUCKET(@timestamp, 60, ?_tstart, ?_tend)';
const TW = 'WHERE @timestamp <= ?_tend AND @timestamp > ?_tstart';
const timeAxis = { x: { scale: 'temporal', title: { visible: false }, domain: { type: 'fit', rounding: false } }, y: { title: { visible: false } } };
const noAxisTitles = { x: { title: { visible: false } }, y: { title: { visible: false } } };

let seq = 0;
const g = (x: number, y: number, w: number, h: number) => ({ x, y, w, h });
function metric(grid: object, title: string, query: string, column: string, format?: object): Panel {
  return { type: 'vis', id: `p${++seq}`, grid, config: { title: '', type: 'metric', data_source: { type: 'esql', query }, metrics: [{ type: 'primary', column, label: title, ...(format ? { format } : {}) }] } };
}
function xy(grid: object, title: string, layer: Record<string, unknown>, temporal = true): Panel {
  return { type: 'vis', id: `p${++seq}`, grid, config: { title, type: 'xy', axis: temporal ? timeAxis : noAxisTitles, layers: [layer] } };
}
function table(grid: object, title: string, query: string, rows: string[], metrics: Array<string | { column: string; format?: object; label?: string }>): Panel {
  return {
    type: 'vis', id: `p${++seq}`, grid,
    config: {
      title, type: 'data_table', data_source: { type: 'esql', query },
      rows: rows.map((column) => ({ column })),
      metrics: metrics.map((m) => (typeof m === 'string' ? { column: m } : m)),
    },
  };
}
function markdown(grid: object, content: string): Panel {
  return { type: 'markdown', id: `p${++seq}`, grid, config: { content } };
}
function links(grid: object, ns: Ns, atual: string): Panel {
  const dests = DASHES.filter((d) => d !== atual).map((d) => ({ type: 'dashboardLink', destination: dashId(d, ns), label: NOME[d] }));
  return { type: 'links', id: `p${++seq}`, grid, config: { layout: 'horizontal', links: dests } };
}

const DASHES = ['operacao', 'atendimento', 'negocio', 'saude', 'guia'] as const;
type Dash = (typeof DASHES)[number];
export const dashId = (d: Dash, ns: Ns) => `quiver-tap-${d}-${ns}`;
const NOME: Record<Dash, string> = { operacao: 'Operação', atendimento: 'Investigar um atendimento', negocio: 'Negócio', saude: 'Saúde da plataforma', guia: 'Guia: como investigar' };
const titulo = (d: Dash, ns: Ns) => `Quiver Tap · ${NOME[d]} (${ns.toUpperCase()})`;

const brl = { type: 'custom', pattern: 'R$ 0,0.00' };
const ms = { type: 'number', decimals: 0, suffix: ' ms' };
const pct = { type: 'number', decimals: 1, suffix: '%' };
const int = { type: 'number', decimals: 0 };

function operacao(ns: Ns): { title: string; description: string; panels: Panel[] } {
  const F = `FROM logs-functional.otel-${ns}`;
  const tipo = 'COALESCE(attributes.app.erro.tipo, CONCAT("http_", TO_STRING(attributes.http.response.status_code)))';
  const acao = `EVAL acao = attributes.app.action.name`;
  const join = `LOOKUP JOIN ${LOOKUP_INDEX} ON acao | EVAL Ação = COALESCE(descricao, acao)`;
  return {
    title: titulo('operacao', ns),
    description: 'Quem usou o sistema, o que foi recusado ou falhou e onde está lento. Fonte: trilha funcional (1 documento por ação).',
    panels: [
      links(g(0, 0, 48, 3), ns, 'operacao'),
      metric(g(0, 3, 8, 6), 'Ações', `${F} | STATS v = COUNT()`, 'v', int),
      metric(g(8, 3, 8, 6), 'Empresas ativas', `${F} | STATS v = COUNT_DISTINCT(attributes.cervejaria.id)`, 'v', int),
      metric(g(16, 3, 8, 6), 'Pessoas ativas', `${F} | STATS v = COUNT_DISTINCT(attributes.user.id)`, 'v', int),
      metric(g(24, 3, 8, 6), 'Recusadas', `${F} | STATS t = COUNT(), r = COUNT(CASE(attributes.app.action.result == "rejected", 1, null)) | EVAL v = ROUND(r * 100.0 / t, 1)`, 'v', pct),
      metric(g(32, 3, 8, 6), 'Falhas do servidor (5xx)', `${F} | STATS v = COUNT(CASE(attributes.http.response.status_code >= 500, 1, null))`, 'v', int),
      metric(g(40, 3, 8, 6), 'Tempo de resposta p95', `${F} | STATS v = PERCENTILE(attributes.app.action.duration_ms, 95)`, 'v', ms),
      xy(g(0, 9, 32, 13), 'Ações no tempo, por resultado', {
        type: 'bar_stacked',
        data_source: { type: 'esql', query: `${F} | ${TW} | EVAL Resultado = CASE(attributes.http.response.status_code >= 500, "Falhou", attributes.app.action.result == "rejected", "Recusada", "Aceita") | STATS Ações = COUNT() BY ${TS}, Resultado` },
        x: { column: TS, label: '@timestamp' }, y: [{ column: 'Ações' }], breakdown_by: { column: 'Resultado' },
      }),
      xy(g(32, 9, 16, 13), 'Recusas por motivo', {
        type: 'bar_horizontal',
        data_source: { type: 'esql', query: `${F} | WHERE attributes.app.action.result == "rejected" | EVAL Motivo = ${tipo} | STATS Recusas = COUNT() BY Motivo | SORT Recusas DESC | LIMIT 8` },
        x: { column: 'Motivo' }, y: [{ column: 'Recusas' }],
      }, false),
      table(g(0, 22, 24, 13), 'Ações mais recusadas',
        `${F} | WHERE attributes.app.action.result == "rejected" | ${acao} | STATS Recusas = COUNT(), Pessoas = COUNT_DISTINCT(attributes.user.id) BY acao | ${join} | SORT Recusas DESC | LIMIT 15 | KEEP Ação, Recusas, Pessoas`,
        ['Ação'], [{ column: 'Recusas', format: int }, { column: 'Pessoas', format: int }]),
      table(g(24, 22, 24, 13), 'Ações mais lentas (p95)',
        `${F} | WHERE attributes.app.consulta.automatica IS NULL OR attributes.app.consulta.automatica == false | ${acao} | STATS Vezes = COUNT(), p95 = PERCENTILE(attributes.app.action.duration_ms, 95), SQL = ROUND(AVG(attributes.app.database.query_count), 0) BY acao | WHERE Vezes >= 3 | ${join} | SORT p95 DESC | LIMIT 15 | KEEP Ação, p95, SQL, Vezes`,
        ['Ação'], [{ column: 'p95', label: 'p95', format: ms }, { column: 'SQL', label: 'SQL médio', format: int }, { column: 'Vezes', format: int }]),
      table(g(0, 35, 24, 12), 'Uso por empresa',
        `${F} | WHERE attributes.empresa.name IS NOT NULL | STATS Ações = COUNT(), Pessoas = COUNT_DISTINCT(attributes.user.id), r = COUNT(CASE(attributes.app.action.result == "rejected", 1, null)), Última = MAX(@timestamp) BY Empresa = attributes.empresa.name | EVAL Recusadas = ROUND(r * 100.0 / Ações, 1) | SORT Ações DESC | KEEP Empresa, Ações, Pessoas, Recusadas, Última`,
        ['Empresa'], [{ column: 'Ações', format: int }, { column: 'Pessoas', format: int }, { column: 'Recusadas', label: 'Recusadas', format: pct }, { column: 'Última', label: 'Última ação' }]),
      xy(g(24, 35, 24, 12), 'Telas mais usadas', {
        type: 'bar_horizontal',
        data_source: { type: 'esql', query: `${F} | WHERE attributes.ui.screen IS NOT NULL | STATS Ações = COUNT() BY Tela = attributes.ui.screen | SORT Ações DESC | LIMIT 10` },
        x: { column: 'Tela' }, y: [{ column: 'Ações' }],
      }, false),
      { type: 'discover_session', id: `p${++seq}`, grid: g(0, 47, 48, 18), config: { ref_id: `quiver-tap-functional-${ns}-acoes` } },
    ],
  };
}

function atendimento(ns: Ns): { title: string; description: string; panels: Panel[] } {
  const F = `FROM logs-functional.otel-${ns}`;
  return {
    title: titulo('atendimento', ns),
    description: 'O que uma pessoa, comanda, pedido ou caixa fez. Filtre pela barra de busca e veja a linha do tempo.',
    panels: [
      links(g(0, 0, 48, 3), ns, 'atendimento'),
      markdown(g(0, 3, 48, 5),
        '**Como investigar:** digite na barra de busca acima e aperte Enter. Exemplos:\n' +
        '`attributes.user.name : "Maria*"` · `attributes.empresa.name : "Churrasquinho*"` · `attributes.app.entity.comanda : "<id>"` · `attributes.correlationId : "<id do erro>"`.\n' +
        'Ou passe o mouse sobre um valor da tabela abaixo e clique em **＋ (filtrar)**. Ajuste o período no canto superior direito.'),
      metric(g(0, 8, 12, 6), 'Ações', `${F} | STATS v = COUNT()`, 'v', int),
      metric(g(12, 8, 12, 6), 'Recusadas', `${F} | STATS v = COUNT(CASE(attributes.app.action.result == "rejected", 1, null))`, 'v', int),
      metric(g(24, 8, 12, 6), 'Falhas do servidor', `${F} | STATS v = COUNT(CASE(attributes.http.response.status_code >= 500, 1, null))`, 'v', int),
      metric(g(36, 8, 12, 6), 'Tempo de resposta p95', `${F} | STATS v = PERCENTILE(attributes.app.action.duration_ms, 95)`, 'v', ms),
      { type: 'discover_session', id: `p${++seq}`, grid: g(0, 14, 48, 20), config: { ref_id: `quiver-tap-functional-${ns}-acoes` } },
      table(g(0, 34, 28, 12), 'Cancelamentos',
        `${F} | WHERE attributes.app.cancelamento.tipo IS NOT NULL | STATS Vezes = COUNT(), Itens = SUM(attributes.app.cancelamento.quantidade), Retirado = SUM(attributes.app.cancelamento.valor_retirado) BY Tipo = attributes.app.cancelamento.tipo, Motivo = attributes.app.cancelamento.motivo | SORT Vezes DESC | LIMIT 20`,
        ['Tipo', 'Motivo'], [{ column: 'Vezes', format: int }, { column: 'Itens', label: 'Itens', format: int }, { column: 'Retirado', label: 'Valor retirado', format: brl }]),
      table(g(28, 34, 20, 12), 'Logins recusados',
        `${F} | WHERE attributes.app.login.resultado IS NOT NULL AND attributes.app.login.resultado == "recusado" | STATS Tentativas = COUNT(), Última = MAX(@timestamp) BY Motivo = COALESCE(attributes.app.login.motivo, attributes.app.login.resultado) | SORT Tentativas DESC`,
        ['Motivo'], [{ column: 'Tentativas', format: int }, { column: 'Última', label: 'Última' }]),
    ],
  };
}

function negocio(ns: Ns): { title: string; description: string; panels: Panel[] } {
  const M = `FROM metrics-generic.otel-${ns} | WHERE scope.name == "quiver-tap-business"`;
  const V = 'TO_DOUBLE(metrics.quiver.vendas.valor_centavos)';
  const C = 'TO_DOUBLE(metrics.quiver.comandas.fechadas)';
  return {
    title: titulo('negocio', ns),
    description: 'Vendas e comandas fechadas, por empresa e no tempo. Fonte: métricas de negócio da API (gravadas depois do commit).',
    panels: [
      links(g(0, 0, 48, 3), ns, 'negocio'),
      metric(g(0, 3, 8, 6), 'Vendas', `${M} | STATS v = SUM(${V}) / 100.0`, 'v', brl),
      metric(g(8, 3, 8, 6), 'Vendas fechadas (comandas e avulsas)', `${M} | STATS v = SUM(${C})`, 'v', int),
      metric(g(16, 3, 8, 6), 'Ticket médio', `${M} | STATS v = SUM(${V}) / 100.0, c = SUM(${C}) | EVAL t = v / c`, 't', brl),
      metric(g(24, 3, 8, 6), 'Empresas que venderam', `${M} | WHERE metrics.quiver.vendas.valor_centavos IS NOT NULL | STATS v = COUNT_DISTINCT(attributes.cervejaria.slug)`, 'v', int),
      metric(g(32, 3, 8, 6), 'Caixas fechados sem diferença', `${M} | WHERE metrics.quiver.caixa.fechamentos IS NOT NULL | STATS t = SUM(TO_DOUBLE(metrics.quiver.caixa.fechamentos)), ok = SUM(CASE(attributes.quiver.caixa.com_divergencia == "nao", TO_DOUBLE(metrics.quiver.caixa.fechamentos), 0.0)) | EVAL v = ROUND(ok * 100.0 / t, 1)`, 'v', pct),
      metric(g(40, 3, 8, 6), 'Divergência de caixa', `${M} | WHERE metrics.quiver.caixa.divergencia_centavos IS NOT NULL | STATS v = SUM(TO_DOUBLE(metrics.quiver.caixa.divergencia_centavos)) / 100.0`, 'v', brl),
      xy(g(0, 9, 32, 13), 'Vendas no tempo', {
        type: 'bar_stacked',
        data_source: { type: 'esql', query: `${M} | ${TW} | WHERE metrics.quiver.vendas.valor_centavos IS NOT NULL | STATS Vendas = SUM(${V}) / 100.0 BY ${TS}, Empresa = attributes.cervejaria.slug` },
        x: { column: TS, label: '@timestamp' }, y: [{ column: 'Vendas', format: brl }], breakdown_by: { column: 'Empresa' },
      }),
      table(g(32, 9, 16, 13), 'Vendas por empresa',
        `${M} | WHERE attributes.cervejaria.slug IS NOT NULL | STATS Vendas = SUM(${V}) / 100.0, Comandas = SUM(${C}) BY Empresa = attributes.cervejaria.slug | EVAL Ticket = Vendas / Comandas | SORT Vendas DESC`,
        ['Empresa'], [{ column: 'Vendas', format: brl }, { column: 'Comandas', format: int }, { column: 'Ticket', label: 'Ticket médio', format: brl }]),
      {
        type: 'vis', id: `p${++seq}`, grid: g(0, 22, 24, 13),
        config: {
          title: 'Quando as comandas fecham (dia × hora)', type: 'heatmap',
          data_source: { type: 'esql', query: `${M} | WHERE metrics.quiver.comandas.fechadas IS NOT NULL | EVAL Hora = DATE_EXTRACT("hour_of_day", @timestamp), d = DATE_EXTRACT("day_of_week", @timestamp), Dia = CASE(d == 1, "1 seg", d == 2, "2 ter", d == 3, "3 qua", d == 4, "4 qui", d == 5, "5 sex", d == 6, "6 sáb", "7 dom") | STATS Comandas = SUM(${C}) BY Hora, Dia` },
          x: { column: 'Hora' }, y: { column: 'Dia' }, metric: { column: 'Comandas' },
        },
      },
      xy(g(24, 22, 24, 13), 'Transações registradas, por tipo', {
        type: 'bar_horizontal',
        data_source: { type: 'esql', query: `${M} | WHERE attributes.quiver.transacao.tipo IS NOT NULL | STATS Transações = SUM(TO_DOUBLE(metrics.quiver.transacao.total)) BY Tipo = attributes.quiver.transacao.tipo | SORT Transações DESC | LIMIT 10` },
        x: { column: 'Tipo' }, y: [{ column: 'Transações' }],
      }, false),
      {
        type: 'vis', id: `p${++seq}`, grid: g(0, 35, 48, 12),
        config: {
          title: 'Tempo de preparo na cozinha (mediana e p90)', type: 'xy',
          axis: timeAxis,
          layers: [{
            type: 'line',
            data_source: { type: 'data_view_spec', index_pattern: `metrics-generic.otel-${ns}`, time_field: '@timestamp' },
            x: { operation: 'date_histogram', field: '@timestamp' },
            y: [
              { operation: 'median', field: 'metrics.quiver.cozinha.tempo_preparo_ms', label: 'Mediana', format: { type: 'duration', from: 'ms', to: 'min' } },
              { operation: 'percentile', percentile: 90, field: 'metrics.quiver.cozinha.tempo_preparo_ms', label: 'p90', format: { type: 'duration', from: 'ms', to: 'min' } },
            ],
          }],
        },
      },
    ],
  };
}

function saude(ns: Ns): { title: string; description: string; panels: Panel[] } {
  const T = `FROM traces-generic.otel-${ns} | WHERE kind == "Server"`;
  const H = 'FROM metrics-httpcheckreceiver.otel-infra | WHERE metrics.httpcheck.status IS NOT NULL';
  const HOST = 'FROM metrics-hostmetricsreceiver.otel-infra';
  const P = `FROM metrics-generic.otel-${ns}`;
  const L = `FROM logs-technical.otel-${ns}`;
  const panels: Panel[] = [
    links(g(0, 0, 48, 3), ns, 'saude'),
    metric(g(0, 3, 8, 6), 'Verificações de saúde OK', `${H} | WHERE attributes.http.status_class == "2xx" | STATS v = AVG(metrics.httpcheck.status) * 100`, 'v', pct),
    metric(g(8, 3, 8, 6), 'API p95', `${T} | STATS v = PERCENTILE(duration, 95) / 1000000.0`, 'v', ms),
    metric(g(16, 3, 8, 6), 'Respostas 5xx da API', `${T} | STATS v = COUNT(CASE(attributes.http.response.status_code >= 500, 1, null))`, 'v', int),
    metric(g(24, 3, 8, 6), 'Avisos e erros nos logs', `${L} | STATS v = COUNT(CASE(severity_text IN ("warn", "error", "fatal"), 1, null))`, 'v', int),
    metric(g(32, 3, 8, 6), 'CPU do servidor', `${HOST} | WHERE metrics.system.cpu.utilization IS NOT NULL | STATS v = AVG(metrics.system.cpu.utilization) * 100`, 'v', pct),
    metric(g(40, 3, 8, 6), 'Memória do servidor', `${HOST} | WHERE metrics.system.memory.utilization IS NOT NULL | STATS v = AVG(metrics.system.memory.utilization) * 100`, 'v', pct),
    xy(g(0, 9, 24, 12), 'Tempo de resposta da API (p95)', {
      type: 'line',
      data_source: { type: 'esql', query: `${T} | ${TW} | STATS p95 = PERCENTILE(duration, 95) / 1000000.0 BY ${TS}` },
      x: { column: TS, label: '@timestamp' }, y: [{ column: 'p95', label: 'p95', format: ms }],
    }),
    xy(g(24, 9, 24, 12), 'Verificações de saúde que falharam', {
      type: 'bar_stacked',
      data_source: { type: 'esql', query: `${H} | ${TW} | WHERE attributes.http.status_class == "2xx" | EVAL Endereço = attributes.http.url | STATS Falhas = SUM(CASE(metrics.httpcheck.status == 0, 1, 0)) BY ${TS}, Endereço` },
      x: { column: TS, label: '@timestamp' }, y: [{ column: 'Falhas' }], breakdown_by: { column: 'Endereço' },
    }),
    xy(g(0, 21, 24, 12), 'CPU e memória do servidor', {
      type: 'line',
      data_source: { type: 'esql', query: `${HOST} | ${TW} | STATS CPU = AVG(metrics.system.cpu.utilization) * 100, Memória = AVG(metrics.system.memory.utilization) * 100 BY ${TS}` },
      x: { column: TS, label: '@timestamp' }, y: [{ column: 'CPU', format: pct }, { column: 'Memória', format: pct }],
    }),
    xy(g(24, 21, 24, 12), 'Processo da API: event loop e memória', {
      type: 'line',
      data_source: { type: 'esql', query: `${P} | ${TW} | WHERE metrics.nodejs.eventloop.utilization IS NOT NULL OR metrics.v8js.memory.heap.used IS NOT NULL | STATS \`Event loop (%)\` = AVG(metrics.nodejs.eventloop.utilization) * 100, \`Heap (MB)\` = SUM(metrics.v8js.memory.heap.used) / 1048576.0 / COUNT_DISTINCT(@timestamp) BY ${TS}` },
      x: { column: TS, label: '@timestamp' }, y: [{ column: 'Event loop (%)', format: pct }, { column: 'Heap (MB)', format: { type: 'number', decimals: 0, suffix: ' MB' } }],
    }),
    table(g(0, 33, 48, 12), 'Rotas com mais respostas 5xx',
      `${T} | WHERE attributes.http.response.status_code >= 500 | STATS Falhas = COUNT(), Última = MAX(@timestamp) BY Rota = name | SORT Falhas DESC | LIMIT 15`,
      ['Rota'], [{ column: 'Falhas', format: int }, { column: 'Última', label: 'Última' }]),
  ];
  if (ns === 'prd') {
    panels.push(
      table(g(0, 45, 16, 10), 'Backups', 'FROM logs-backup_status.otel-infra | STATS Execuções = COUNT(), Falhas = COUNT(CASE(attributes.status != "ok", 1, null)), Último = MAX(@timestamp) BY Tarefa = attributes.job, Externa = attributes.offsite | SORT Último DESC', ['Tarefa', 'Externa'], [{ column: 'Execuções', format: int }, { column: 'Falhas', format: int }, { column: 'Último', label: 'Último' }]),
      table(g(16, 45, 16, 10), 'Contêineres: reinícios e quedas', 'FROM logs-docker_state.otel-infra | STATS Reinícios = MAX(attributes.restarts), Quedas = COUNT(CASE(attributes.status != "running" OR attributes.health == "unhealthy" OR attributes.oom_killed == true, 1, null)), Visto = MAX(@timestamp) BY Contêiner = attributes.container | SORT Reinícios DESC, Quedas DESC', ['Contêiner'], [{ column: 'Reinícios', format: int }, { column: 'Quedas', label: 'Registros fora do ar', format: int }, { column: 'Visto', label: 'Último registro' }]),
      metric(g(32, 45, 16, 10), 'Último sinal do analista de suporte', 'FROM logs-support_analyst.heartbeat-prd | STATS v = MAX(@timestamp)', 'v'),
    );
  }
  return {
    title: titulo('saude', ns),
    description: 'O sistema está no ar e saudável? API, verificações de saúde, servidor e processo' + (ns === 'prd' ? ', backups e contêineres.' : '.'),
    panels,
  };
}

/**
 * Empilha os blocos do guia em largura total. Alturas medidas no Kibana a 1280 e 1440 px de largura, com folga,
 * para o texto caber sem barra de rolagem dentro do painel.
 */
function empilha(blocos: Array<[string | typeof links, number]>, ns: Ns): Panel[] {
  let y = 0;
  return blocos.map(([conteudo, h]) => {
    const p = typeof conteudo === 'string' ? markdown(g(0, y, 48, h), conteudo) : links(g(0, y, 48, h), ns, 'guia');
    y += h;
    return p;
  });
}

/** Guia só de texto (kibana-guia.ts): fontes, ids que ligam tudo, receitas e campos. */
function guia(ns: Ns): { title: string; description: string; panels: Panel[] } {
  return {
    title: titulo('guia', ns),
    description: 'Como achar o que uma pessoa fez e por que algo deu errado: as fontes de dados, os ids que ligam uma à outra, receitas com a busca pronta e para que serve cada campo.',
    panels: empilha([
      [links, 3],
      [secaoIntro(ns), 12],
      [secaoFontes(ns), 16],
      [secaoIds(), 27],
      [secaoReceitas(ns, 'kibana'), 41],
      // A tabela de campos cresce com o dicionário: ~1,6 linha de grade por campo, 4 por grupo.
      [secaoCamposTrilha(), 14 + 4 * new Set(FIELD_DICTIONARY.map((f) => f.group)).size + Math.ceil(1.6 * FIELD_DICTIONARY.length)],
      [secaoCamposOutras(ns), 34],
    ], ns),
  };
}

const withEscaped = <T extends { panels: Panel[] }>(d: T): T => ({ ...d, panels: escapePanels(d.panels) });
/** ES|QL exige crase em identificador com acento; as colunas dos painéis seguem sem crase. */
const IDENT_ACENTO = /(?<![`"\p{L}\p{N}_])(Ações|Ação|Última|Último|Memória|Endereço|Transações|Contêiner|Execuções|Reinícios)(?![`"\p{L}\p{N}_])/gu;
export function esqlEscape(q: string): string {
  return q.split('"').map((parte, i) => (i % 2 ? parte : parte.replace(IDENT_ACENTO, '`$1`'))).join('"');
}
function escapePanels(panels: Panel[]): Panel[] {
  for (const p of panels as Array<Record<string, any>>) {
    const c = p.config ?? {};
    if (c.data_source?.type === 'esql') c.data_source.query = esqlEscape(c.data_source.query);
    for (const l of c.layers ?? []) if (l.data_source?.type === 'esql') l.data_source.query = esqlEscape(l.data_source.query);
  }
  return panels;
}

export function dashboards(ns: Ns): Array<{ id: string; body: { title: string; description: string; panels: Panel[]; time_range: object } }> {
  seq = 0;
  return [
    { id: dashId('operacao', ns), body: { ...withEscaped(operacao(ns)), time_range: { from: 'now-24h', to: 'now' } } },
    { id: dashId('atendimento', ns), body: { ...withEscaped(atendimento(ns)), time_range: { from: 'now-24h', to: 'now' } } },
    { id: dashId('negocio', ns), body: { ...withEscaped(negocio(ns)), time_range: { from: 'now-7d', to: 'now' } } },
    { id: dashId('saude', ns), body: { ...withEscaped(saude(ns)), time_range: { from: 'now-24h', to: 'now' } } },
    { id: dashId('guia', ns), body: { ...guia(ns), time_range: { from: 'now-7d', to: 'now' } } },
  ];
}

/** Toda consulta ES|QL de um dashboard (painel e camadas), com o título do painel. */
export function esqlQueries(body: { panels: Panel[] }): Array<{ titulo: string; query: string }> {
  const out: Array<{ titulo: string; query: string }> = [];
  for (const p of body.panels as Array<Record<string, any>>) {
    const c = p.config ?? {};
    const titulo = c.title || c.metrics?.[0]?.label || p.type;
    if (c.data_source?.type === 'esql') out.push({ titulo, query: c.data_source.query });
    for (const l of c.layers ?? []) if (l.data_source?.type === 'esql') out.push({ titulo, query: l.data_source.query });
  }
  return out;
}
