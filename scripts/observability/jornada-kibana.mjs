#!/usr/bin/env node
// Gera os saved objects da jornada do usuario (TAP-160) por ambiente.
// Uso: node scripts/observability/jornada-kibana.mjs --env dev|prd [--write]
//   sem --write imprime o NDJSON; com --write grava deploy/observability/kibana-jornada-dashboard-<env>.ndjson
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const MIGRATION = { coreMigrationVersion: '8.8.0' };
const UI_EVENTS = 'attributes.event.action : ui.*';

export function dataViewId(env) {
  return `quiver-tap-audit-${env}`;
}

export function dashboardId(env) {
  return `quiver-tap-jornada-${env}`;
}

function assertEnv(env) {
  if (env !== 'dev' && env !== 'prd') throw new Error('Use --env dev ou --env prd');
}

/**
 * Linha do tempo (TAP-203), ordem de leitura:
 * quando → quem → o quê → onde (tela) → cenário → status → erro semântico → erro técnico
 */
export const TIMELINE_COLUMNS = [
  '@timestamp',
  'attributes.user.name',
  'attributes.metadata.operation',
  'attributes.metadata.intent.summary',
  'attributes.ui.route',
  'attributes.metadata.context.resumo',
  'attributes.metadata.context.clienteNome',
  'attributes.metadata.context.clienteTelefone',
  'attributes.event.outcome',
  'attributes.metadata.actionOutcome',
  'attributes.error.message',
  'attributes.metadata.kind',
  'attributes.metadata.scenario',
  'attributes.metadata.httpStatus',
  'attributes.metadata.apiCode',
  'attributes.error.type',
];

/** Falhas: mesmo eixo + correlationId. */
export const ERROR_COLUMNS = [
  '@timestamp',
  'attributes.user.name',
  'attributes.metadata.operation',
  'attributes.metadata.intent.summary',
  'attributes.ui.route',
  'attributes.metadata.context.resumo',
  'attributes.metadata.context.clienteNome',
  'attributes.metadata.context.clienteTelefone',
  'attributes.error.message',
  'attributes.metadata.kind',
  'attributes.metadata.scenario',
  'attributes.metadata.httpStatus',
  'attributes.metadata.apiCode',
  'attributes.error.type',
  'attributes.correlationId',
];

const FIELD_LABELS = {
  '@timestamp': 'Quando',
  'attributes.user.name': 'Quem',
  'attributes.metadata.operation': 'O que (operacao)',
  'attributes.metadata.intent.summary': 'O que (detalhe)',
  'attributes.ui.route': 'Onde (tela)',
  'attributes.metadata.context.resumo': 'Cenario',
  'attributes.metadata.context.clienteNome': 'Cliente',
  'attributes.metadata.context.clienteTelefone': 'Telefone',
  'attributes.event.outcome': 'Status',
  'attributes.metadata.actionOutcome': 'Status (acao)',
  'attributes.error.message': 'Erro semantico',
  'attributes.metadata.kind': 'Erro tecnico (tipo)',
  'attributes.metadata.scenario': 'Erro tecnico (cenario)',
  'attributes.metadata.httpStatus': 'HTTP',
  'attributes.metadata.apiCode': 'Codigo API',
  'attributes.error.type': 'Erro tecnico (classe)',
  'attributes.correlationId': 'Correlation ID',
  'ui.vital.label': 'Metrica (Web Vital)',
};

/** Siglas Web Vitals → rótulo didático (Lens não tem tooltip HTML em célula). */
export const VITAL_LABELS = {
  LCP: 'LCP — Maior conteudo (Largest Contentful Paint)',
  FCP: 'FCP — Primeiro conteudo (First Contentful Paint)',
  TTFB: 'TTFB — Tempo ate o 1o byte',
  CLS: 'CLS — Estabilidade de layout',
  INP: 'INP — Resposta a interacao',
};

export const VITAL_LABEL_FIELD = 'ui.vital.label';

const VITAL_LABEL_SCRIPT = `
String n = '';
if (doc.containsKey('attributes.ui.vital.name.keyword') && doc['attributes.ui.vital.name.keyword'].size() != 0) {
  n = doc['attributes.ui.vital.name.keyword'].value;
} else if (doc.containsKey('attributes.ui.vital.name') && doc['attributes.ui.vital.name'].size() != 0) {
  n = doc['attributes.ui.vital.name'].value.toString();
}
if (n.equals('LCP')) {
  emit('LCP — Maior conteudo (Largest Contentful Paint)');
} else if (n.equals('FCP')) {
  emit('FCP — Primeiro conteudo (First Contentful Paint)');
} else if (n.equals('TTFB')) {
  emit('TTFB — Tempo ate o 1o byte');
} else if (n.equals('CLS')) {
  emit('CLS — Estabilidade de layout');
} else if (n.equals('INP')) {
  emit('INP — Resposta a interacao');
} else if (n.length() > 0) {
  emit(n);
} else {
  emit('desconhecido');
}
`.trim();

const WEB_VITALS_DESCRIPTION =
  'LCP=maior conteudo; FCP=primeiro conteudo; TTFB=1o byte; CLS=estabilidade de layout; INP=resposta a interacao.';

/**
 * Centro padrão Grande Vitória-ES (GeoIP 30d PRD: Vila Velha > Vitória > Serra;
 * região Espírito Santo ~98% dos eventos com geo).
 */
const MAP_CENTER_GRANDE_VITORIA = { lon: -40.30, lat: -20.30, zoom: 11 };

function dataView(env) {
  const fieldAttrs = Object.fromEntries(
    Object.entries(FIELD_LABELS).map(([field, customLabel]) => [field, { customLabel }]),
  );
  const runtimeFieldMap = {
    [VITAL_LABEL_FIELD]: {
      type: 'keyword',
      script: { source: VITAL_LABEL_SCRIPT },
    },
  };
  return {
    type: 'index-pattern',
    id: dataViewId(env),
    attributes: {
      title: `logs-audit*.otel-${env}`,
      name: `Quiver Tap Jornada ${env.toUpperCase()}`,
      timeFieldName: '@timestamp',
      fieldAttrs: JSON.stringify(fieldAttrs),
      runtimeFieldMap: JSON.stringify(runtimeFieldMap),
    },
    references: [],
    typeMigrationVersion: '8.0.0',
    ...MIGRATION,
  };
}

/** Colunas da camada semântica (TAP-209): frase, tela, quem, SQL, integração. */
export const JOURNEY_COLUMNS = [
  'message',
  'attributes.ui.screen',
  'attributes.user.email',
  'attributes.cliente.nome',
  'attributes.cliente.telefone',
  'attributes.db.query',
  'attributes.http.route',
  'trace.id',
];

const ACTION_QUERY = 'attributes.event.action : ("ui.submit" or "ui.error")';
const SUCCESS_QUERY =
  'attributes.event.action : "ui.submit" and (attributes.event.outcome : "success" or attributes.metadata.actionOutcome : "success")';
const ERROR_QUERY = 'attributes.event.action : "ui.error"';

function savedSearch(env, slug, title, description, query, columns) {
  return {
    type: 'search',
    id: `quiver-tap-jornada-${env}-${slug}`,
    attributes: {
      title,
      description,
      columns,
      sort: [['@timestamp', 'desc']],
      kibanaSavedObjectMeta: {
        searchSourceJSON: JSON.stringify({
          query: { language: 'kuery', query },
          filter: [],
          indexRefName: 'kibanaSavedObjectMeta.searchSourceJSON.index',
        }),
      },
    },
    references: [{ id: dataViewId(env), name: 'kibanaSavedObjectMeta.searchSourceJSON.index', type: 'index-pattern' }],
    typeMigrationVersion: '10.5.0',
    ...MIGRATION,
  };
}

function terms(label, field, size, orderColumn) {
  return {
    label, dataType: 'string', operationType: 'terms', sourceField: field, isBucketed: true,
    params: { size, orderBy: { type: 'column', columnId: orderColumn }, orderDirection: 'desc', otherBucket: true, missingBucket: false },
  };
}

const count = (label) => ({ label, dataType: 'number', operationType: 'count', sourceField: '___records___', isBucketed: false });

function lens(env, slug, title, query, columns, visualizationType, visualization, description = '') {
  return {
    type: 'lens',
    id: `quiver-tap-jornada-${env}-${slug}`,
    attributes: {
      title,
      description,
      visualizationType,
      state: {
        datasourceStates: {
          formBased: { layers: { l1: { columnOrder: Object.keys(columns), columns, incompleteColumns: {} } } },
        },
        visualization,
        query: { language: 'kuery', query },
        filters: [],
        adHocDataViews: {},
        internalReferences: [],
      },
    },
    references: [{ type: 'index-pattern', id: dataViewId(env), name: 'indexpattern-datasource-layer-l1' }],
    typeMigrationVersion: '8.9.0',
    ...MIGRATION,
  };
}

function horizontalBars(env, slug, title, query, field, fieldLabel, size) {
  return lens(env, slug, title, query, { c1: terms(fieldLabel, field, size, 'c2'), c2: count('Eventos') }, 'lnsXY', {
    preferredSeriesType: 'bar_horizontal',
    legend: { isVisible: false, position: 'right' },
    valueLabels: 'show',
    layers: [{ layerId: 'l1', layerType: 'data', seriesType: 'bar_horizontal', xAccessor: 'c1', accessors: ['c2'] }],
  });
}

function table(env, slug, title, query, columns, description = '') {
  return lens(env, slug, title, query, columns, 'lnsDatatable', {
    layerId: 'l1',
    layerType: 'data',
    columns: Object.keys(columns).map((columnId) => ({ columnId })),
  }, description);
}

function cityMap(env) {
  const layers = [
    { id: 'basemap', type: 'EMS_VECTOR_TILE', sourceDescriptor: { type: 'EMS_TMS', isAutoSelect: true, lightModeDefault: 'road_map_desaturated' }, visible: true, alpha: 1, minZoom: 0, maxZoom: 24, label: null, style: { type: 'EMS_VECTOR_TILE' }, includeInFitToBounds: true },
    {
      id: 'cidades',
      type: 'GEOJSON_VECTOR',
      label: 'Eventos por local',
      visible: true,
      alpha: 0.85,
      minZoom: 0,
      maxZoom: 24,
      includeInFitToBounds: true,
      sourceDescriptor: {
        type: 'ES_GEO_GRID',
        id: 'cidades-source',
        geoField: 'attributes.client.geo.location',
        requestType: 'point',
        resolution: 'COARSE',
        metrics: [{ type: 'count' }],
        applyGlobalQuery: true,
        applyGlobalTime: true,
        applyForceRefresh: true,
        indexPatternRefName: 'layer_1_source_index_pattern',
      },
      style: {
        type: 'VECTOR',
        properties: {
          fillColor: { type: 'STATIC', options: { color: '#E7664C' } },
          lineColor: { type: 'STATIC', options: { color: '#FFFFFF' } },
          lineWidth: { type: 'STATIC', options: { size: 1 } },
          iconSize: { type: 'DYNAMIC', options: { minSize: 6, maxSize: 32, field: { name: 'doc_count', origin: 'source' }, fieldMetaOptions: { isEnabled: true, sigma: 3 } } },
          labelText: { type: 'DYNAMIC', options: { field: { name: 'doc_count', origin: 'source' } } },
        },
        isTimeAware: true,
      },
    },
  ];
  return {
    type: 'map',
    id: `quiver-tap-jornada-${env}-mapa`,
    attributes: {
      title: `Jornada ${env.toUpperCase()} - Onde (mapa)`,
      description: 'Eventos por localizacao aproximada (GeoIP do IP). Centro padrao: Grande Vitoria-ES (Vila Velha/Vitoria/Serra).',
      mapStateJSON: JSON.stringify({
        zoom: MAP_CENTER_GRANDE_VITORIA.zoom,
        center: { lon: MAP_CENTER_GRANDE_VITORIA.lon, lat: MAP_CENTER_GRANDE_VITORIA.lat },
        timeFilters: { from: 'now-24h', to: 'now' },
        refreshConfig: { isPaused: true, interval: 0 },
        query: { query: '', language: 'kuery' },
        filters: [],
        settings: { autoFitToDataBounds: true },
      }),
      layerListJSON: JSON.stringify(layers),
      uiStateJSON: JSON.stringify({ isLayerTOCOpen: true, openTOCDetails: [] }),
    },
    references: [{ name: 'layer_1_source_index_pattern', type: 'index-pattern', id: dataViewId(env) }],
    typeMigrationVersion: '8.4.0',
    ...MIGRATION,
  };
}

export function journeyRuleName(env) {
  return `quiver-tap-ui-error-surge-${env}`;
}

/** Alertable ui.error tecnico: unhandled/legacy or unexpected kind (TAP-177). */
export function uiErrorAlertFilter() {
  return {
    bool: {
      should: [
        { term: { 'attributes.metadata.handled': false } },
        { bool: { must_not: [{ exists: { field: 'attributes.metadata.handled' } }] } },
        { terms: { 'attributes.metadata.kind': ['network', 'api_server', 'ui_bug'] } },
      ],
      minimum_should_match: 1,
    },
  };
}

/** Avisos leves de negocio no Telegram (TAP-188). */
export function uiNegocioAlertFilter() {
  return {
    bool: {
      must: [
        { term: { 'attributes.metadata.handled': true } },
        { terms: { 'attributes.metadata.kind': ['validation', 'api_client'] } },
      ],
    },
  };
}

export function journeyNegocioRuleName(env) {
  return `quiver-tap-ui-negocio-${env}`;
}

export function journeyNegocioRule(env) {
  assertEnv(env);
  return {
    name: journeyNegocioRuleName(env),
    tags: ['quiver-tap', 'TAP-188', env === 'prd' ? 'production' : 'development', 'functional', 'negocio'],
    rule_type_id: '.es-query',
    consumer: 'stackAlerts',
    schedule: { interval: '5m' },
    enabled: true,
    params: {
      index: [`logs-audit*.otel-${env}`],
      timeField: '@timestamp',
      esQuery: JSON.stringify({
        query: {
          bool: {
            must: [
              { term: { 'attributes.event.action': 'ui.error' } },
              { term: { 'attributes.event.outcome': 'failure' } },
              ...uiNegocioAlertFilter().bool.must,
            ],
          },
        },
      }),
      size: 20,
      timeWindowSize: 15,
      timeWindowUnit: 'm',
      thresholdComparator: '>',
      threshold: [0],
      aggType: 'count',
      groupBy: 'all',
      searchType: 'esQuery',
      excludeHitsFromPreviousRun: true,
    },
    actions: [],
    notify_when: 'onActiveAlert',
  };
}

/** .es-query: more than `threshold` alertable ui.error events per screen within 10 minutes. */
export function journeyRule(env, threshold = 5) {
  assertEnv(env);
  return {
    name: journeyRuleName(env),
    tags: ['quiver-tap', 'TAP-160', env === 'prd' ? 'production' : 'development', 'functional'],
    rule_type_id: '.es-query',
    consumer: 'stackAlerts',
    schedule: { interval: '5m' },
    enabled: true,
    params: {
      index: [`logs-audit*.otel-${env}`],
      timeField: '@timestamp',
      esQuery: JSON.stringify({
        query: {
          bool: {
            filter: [
              { term: { 'attributes.event.action': 'ui.error' } },
              uiErrorAlertFilter(),
            ],
          },
        },
      }),
      size: 10,
      timeWindowSize: 10,
      timeWindowUnit: 'm',
      thresholdComparator: '>',
      threshold: [threshold],
      aggType: 'count',
      groupBy: 'top',
      termField: 'attributes.ui.route',
      termSize: 10,
      searchType: 'esQuery',
      excludeHitsFromPreviousRun: false,
    },
    actions: [],
    notify_when: 'onActionGroupChange',
  };
}

export function buildJourneyObjects(env) {
  assertEnv(env);
  const E = env.toUpperCase();
  const dv = dataViewId(env);

  const searches = [
    savedSearch(
      env,
      'linha-tempo',
      `Linha do tempo — quem / o quê / quando / onde / cenário / status (${E})`,
      'TAP-203: Quem → O quê → Onde (tela) → Cenário (cliente) → Status; erro semântico + técnico',
      ACTION_QUERY,
      TIMELINE_COLUMNS,
    ),
    savedSearch(
      env,
      'erros',
      `Erros — semântico e técnico (${E})`,
      'Onde (tela) + mensagem ao usuário + kind/scenario/httpStatus/apiCode',
      ERROR_QUERY,
      ERROR_COLUMNS,
    ),
    savedSearch(
      env,
      'por-usuario',
      `Jornada ampla por usuario ${E}`,
      'Todos os eventos de audit (cliques, HTTP, etc.); filtre por attributes.user.name ou attributes.session.id',
      'attributes.event.category : audit',
      JOURNEY_COLUMNS,
    ),
    savedSearch(
      env,
      'buscas',
      `Buscas ${E}`,
      'Termos digitados em campos de busca',
      'attributes.event.action : "ui.search"',
      ['attributes.user.name', 'attributes.ui.route', 'attributes.ui.search.term', 'attributes.client.geo.city_name'],
    ),
  ];

  const metricSucesso = lens(env, 'metric-sucesso', `Jornada ${E} - Sucessos`, SUCCESS_QUERY, {
    c1: count('Sucessos'),
  }, 'lnsMetric', { layerId: 'l1', layerType: 'data', metricAccessor: 'c1' });

  const metricErro = lens(env, 'metric-erro', `Jornada ${E} - Erros`, ERROR_QUERY, {
    c1: count('Erros'),
  }, 'lnsMetric', { layerId: 'l1', layerType: 'data', metricAccessor: 'c1' });

  const metricUsers = lens(env, 'usuarios-ativos', `Jornada ${E} - Usuarios ativos`, 'attributes.user.id : *', {
    c1: { label: 'Usuarios ativos', dataType: 'number', operationType: 'unique_count', sourceField: 'attributes.user.id', isBucketed: false },
  }, 'lnsMetric', { layerId: 'l1', layerType: 'data', metricAccessor: 'c1' });

  const topOperacoes = table(env, 'top-operacoes', `Jornada ${E} - Top operacoes`, ACTION_QUERY, {
    c1: terms('Operacao', 'attributes.metadata.operation', 15, 'c2'),
    c2: count('Vezes'),
  });

  const errosPorKind = horizontalBars(
    env,
    'erros-por-kind',
    `Jornada ${E} - Erros por tipo`,
    ERROR_QUERY,
    'attributes.metadata.kind',
    'Tipo (semantico)',
    10,
  );

  const eventosPorTela = horizontalBars(
    env,
    'eventos-por-tela',
    `Jornada ${E} - Eventos por tela`,
    UI_EVENTS,
    'attributes.ui.route',
    'Tela',
    12,
  );

  const webVitals = table(
    env,
    'web-vitals-p75',
    `Jornada ${E} - Web vitals p75 por tela`,
    'attributes.event.action : "ui.web_vital"',
    {
      c1: terms('Tela', 'attributes.ui.route', 15, 'c3'),
      c2: terms('Metrica', VITAL_LABEL_FIELD, 5, 'c3'),
      c3: {
        label: 'p75',
        dataType: 'number',
        operationType: 'percentile',
        sourceField: 'attributes.ui.vital.value',
        isBucketed: false,
        params: { percentile: 75 },
      },
    },
    WEB_VITALS_DESCRIPTION,
  );

  const eventosPorCidade = horizontalBars(
    env,
    'eventos-por-cidade',
    `Jornada ${E} - Eventos por cidade`,
    'attributes.client.geo.city_name : *',
    'attributes.client.geo.city_name',
    'Cidade',
    12,
  );

  const visualizations = [
    metricSucesso,
    metricErro,
    metricUsers,
    topOperacoes,
    errosPorKind,
    eventosPorTela,
    webVitals,
    eventosPorCidade,
  ];
  const map = cityMap(env);

  // Hero = linha do tempo; agregados e mapa em seguida.
  const panels = [
    { ref: metricSucesso, type: 'lens', grid: { x: 0, y: 0, w: 16, h: 7 } },
    { ref: metricErro, type: 'lens', grid: { x: 16, y: 0, w: 16, h: 7 } },
    { ref: metricUsers, type: 'lens', grid: { x: 32, y: 0, w: 16, h: 7 } },
    { ref: searches[0], type: 'search', grid: { x: 0, y: 7, w: 48, h: 22 } },
    { ref: searches[1], type: 'search', grid: { x: 0, y: 29, w: 48, h: 14 } },
    { ref: topOperacoes, type: 'lens', grid: { x: 0, y: 43, w: 24, h: 14 } },
    { ref: errosPorKind, type: 'lens', grid: { x: 24, y: 43, w: 24, h: 14 } },
    { ref: eventosPorTela, type: 'lens', grid: { x: 0, y: 57, w: 24, h: 14 } },
    { ref: eventosPorCidade, type: 'lens', grid: { x: 24, y: 57, w: 24, h: 14 } },
    // Mapa full-width; Web vitals imediatamente abaixo (TAP-203).
    { ref: map, type: 'map', grid: { x: 0, y: 71, w: 48, h: 16 } },
    { ref: webVitals, type: 'lens', grid: { x: 0, y: 87, w: 48, h: 14 } },
    { ref: searches[2], type: 'search', grid: { x: 0, y: 101, w: 48, h: 12 } },
  ];

  const userControlId = 'usuario-control';
  const telaControlId = 'tela-control';
  const dashboard = {
    type: 'dashboard',
    id: dashboardId(env),
    attributes: {
      title: `Jornada do usuario - quem / o que / quando / onde / cenario / status (${E})`,
      description:
        'TAP-203: Quem fez o quê, quando, em qual tela, com qual cenário (cliente) e status. Erro semântico = mensagem ao usuário; técnico = kind/scenario/httpStatus/apiCode.',
      panelsJSON: JSON.stringify(panels.map((panel, index) => ({
        type: panel.type,
        gridData: { ...panel.grid, i: String(index + 1) },
        panelIndex: String(index + 1),
        embeddableConfig: {},
        panelRefName: `panel_${index + 1}`,
      }))),
      optionsJSON: JSON.stringify({ useMargins: true, syncColors: false, syncCursor: true, syncTooltips: false, hidePanelTitles: false }),
      timeRestore: true,
      timeFrom: 'now-24h',
      timeTo: 'now',
      kibanaSavedObjectMeta: { searchSourceJSON: JSON.stringify({ query: { query: '', language: 'kuery' }, filter: [] }) },
      controlGroupInput: {
        controlStyle: 'oneLine',
        chainingSystem: 'HIERARCHICAL',
        showApplySelections: false,
        ignoreParentSettingsJSON: JSON.stringify({
          ignoreFilters: false,
          ignoreQuery: false,
          ignoreTimerange: false,
          ignoreValidations: false,
        }),
        panelsJSON: JSON.stringify({
          [userControlId]: {
            type: 'optionsListControl',
            order: 0,
            grow: true,
            width: 'medium',
            explicitInput: {
              id: userControlId,
              dataViewId: dv,
              fieldName: 'attributes.user.name',
              title: 'Quem',
              selectedOptions: [],
              hideExclude: true,
              hideExistsQuery: false,
              existsSelected: false,
              exclude: false,
            },
          },
          [telaControlId]: {
            type: 'optionsListControl',
            order: 1,
            grow: true,
            width: 'medium',
            explicitInput: {
              id: telaControlId,
              dataViewId: dv,
              fieldName: 'attributes.ui.route',
              title: 'Onde (tela)',
              selectedOptions: [],
              hideExclude: true,
              hideExistsQuery: false,
              existsSelected: false,
              exclude: false,
            },
          },
        }),
      },
    },
    references: [
      ...panels.map((panel, index) => ({ name: `panel_${index + 1}`, type: panel.type, id: panel.ref.id })),
      {
        name: `controlGroup_${userControlId}:panel_${userControlId}DataView`,
        type: 'index-pattern',
        id: dv,
      },
      {
        name: `controlGroup_${telaControlId}:panel_${telaControlId}DataView`,
        type: 'index-pattern',
        id: dv,
      },
    ],
    typeMigrationVersion: '10.2.0',
    ...MIGRATION,
  };
  return [dataView(env), ...searches, ...visualizations, map, dashboard];
}

export function toNdjson(objects) {
  return `${objects.map((object) => JSON.stringify(object)).join('\n')}\n`;
}

export function ndjsonPath(env) {
  return join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'deploy', 'observability', `kibana-jornada-dashboard-${env}.ndjson`);
}

export function rulePath(env) {
  return join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'deploy', 'observability', `kibana-alert-ui-error-surge-${env}.json`);
}

export function negocioRulePath(env) {
  return join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'deploy', 'observability', `kibana-alert-ui-negocio-${env}.json`);
}

export function main(argv, { log = console.log } = {}) {
  let env;
  let write = false;
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--env') { env = argv[i + 1]; i += 1; }
    else if (argv[i] === '--write') write = true;
    else throw new Error(`Argumento desconhecido: ${argv[i]}`);
  }
  assertEnv(env);
  const ndjson = toNdjson(buildJourneyObjects(env));
  if (!write) { log(ndjson); return; }
  writeFileSync(ndjsonPath(env), ndjson);
  writeFileSync(rulePath(env), `${JSON.stringify(journeyRule(env), null, 2)}\n`);
  writeFileSync(negocioRulePath(env), `${JSON.stringify(journeyNegocioRule(env), null, 2)}\n`);
  log(`Gravados ${ndjsonPath(env)}, ${rulePath(env)} e ${negocioRulePath(env)}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { main(process.argv.slice(2)); } catch (error) { console.error(error instanceof Error ? error.message : String(error)); process.exitCode = 1; }
}
