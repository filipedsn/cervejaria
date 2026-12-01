#!/usr/bin/env node
/**
 * TAP-199 / TAP-201 — gera 3 dashboards Kibana (aggs clássicas, não TSVB):
 *   Negócio (filtro por empresa), Infra, Performance.
 * Labels semânticos via customLabel; vendas em R$ (runtime field).
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'deploy', 'observability');
mkdirSync(root, { recursive: true });

function metricParams(metricType, field, customLabel) {
  if (metricType === 'count') {
    return customLabel ? { customLabel } : {};
  }
  const p = { field };
  if (customLabel) p.customLabel = customLabel;
  return p;
}

function lineVis({
  id,
  title,
  description,
  dataViewId,
  field,
  metricType = 'sum',
  splitField = null,
  splitLabel = null,
  customLabel = null,
  query = '',
  threshold = null,
  yMax = null,
}) {
  const seriesLabel = customLabel || title;
  const aggs = [
    {
      id: '1',
      enabled: true,
      type: metricType,
      schema: 'metric',
      params: metricParams(metricType, field, seriesLabel),
    },
    {
      id: '2',
      enabled: true,
      type: 'date_histogram',
      schema: 'segment',
      params: {
        field: '@timestamp',
        calendar_interval: 'auto',
        min_doc_count: 1,
        customInterval: '2h',
        timeRangeMode: 'extended_bounds',
        customLabel: 'Tempo',
      },
    },
  ];
  if (splitField) {
    aggs.push({
      id: '3',
      enabled: true,
      type: 'terms',
      schema: 'group',
      params: {
        field: splitField,
        size: 10,
        orderBy: '1',
        order: 'desc',
        otherBucket: false,
        customLabel: splitLabel || 'Empresa',
      },
    });
  }

  const visState = {
    title,
    type: 'line',
    aggs,
    params: {
      grid: { categoryLines: false },
      categoryAxes: [
        {
          id: 'CategoryAxis-1',
          type: 'category',
          position: 'bottom',
          show: true,
          title: {},
          scale: { type: 'linear' },
          labels: { show: true, filter: true, truncate: 100 },
        },
      ],
      valueAxes: [
        {
          id: 'ValueAxis-1',
          name: 'LeftAxis-1',
          type: 'value',
          position: 'left',
          show: true,
          title: { text: seriesLabel },
          scale: {
            type: 'linear',
            mode: 'normal',
            ...(yMax != null ? { max: yMax, min: 0 } : {}),
          },
          labels: { show: true, rotate: 0, filter: false, truncate: 100 },
        },
      ],
      seriesParams: [
        {
          type: 'line',
          data: { id: '1', label: seriesLabel },
          valueAxis: 'ValueAxis-1',
          drawLinesBetweenPoints: true,
          lineWidth: 2,
          show: true,
          showCircles: true,
          interpolate: 'linear',
        },
      ],
      addTooltip: true,
      addLegend: true,
      legendPosition: 'right',
      times: [],
      addTimeMarker: false,
      thresholdLine: threshold
        ? { show: true, value: threshold, width: 2, style: 'full', color: '#E7664C' }
        : { show: false, value: 10, width: 1, style: 'full', color: '#E7664C' },
    },
  };

  const searchSource = {
    indexRefName: 'kibanaSavedObjectMeta.searchSourceJSON.index',
    query: { query, language: 'kuery' },
    filter: [],
  };

  return {
    type: 'visualization',
    id,
    attributes: {
      title,
      description,
      visState: JSON.stringify(visState),
      uiStateJSON: '{}',
      version: 1,
      kibanaSavedObjectMeta: { searchSourceJSON: JSON.stringify(searchSource) },
    },
    references: [
      {
        name: 'kibanaSavedObjectMeta.searchSourceJSON.index',
        type: 'index-pattern',
        id: dataViewId,
      },
    ],
  };
}

function metricVis({
  id,
  title,
  description,
  dataViewId,
  field,
  metricType = 'sum',
  customLabel = null,
  query = '',
}) {
  const seriesLabel = customLabel || title;
  const visState = {
    title,
    type: 'metric',
    aggs: [
      {
        id: '1',
        enabled: true,
        type: metricType,
        schema: 'metric',
        params: metricParams(metricType, field, seriesLabel),
      },
    ],
    params: {
      addTooltip: true,
      addLegend: false,
      type: 'metric',
      metric: {
        percentageMode: false,
        useRanges: false,
        colorSchema: 'Green to Red',
        metricColorMode: 'None',
        colorsRange: [{ from: 0, to: 10000 }],
        labels: { show: true },
        invertColors: false,
        style: { bgFill: '#000', bgColor: false, labelColor: false, subText: '', fontSize: 40 },
      },
    },
  };
  const searchSource = {
    indexRefName: 'kibanaSavedObjectMeta.searchSourceJSON.index',
    query: { query, language: 'kuery' },
    filter: [],
  };
  return {
    type: 'visualization',
    id,
    attributes: {
      title,
      description,
      visState: JSON.stringify(visState),
      uiStateJSON: '{}',
      version: 1,
      kibanaSavedObjectMeta: { searchSourceJSON: JSON.stringify(searchSource) },
    },
    references: [
      {
        name: 'kibanaSavedObjectMeta.searchSourceJSON.index',
        type: 'index-pattern',
        id: dataViewId,
      },
    ],
  };
}

function dashboard({ id, title, description, panels, control = null }) {
  const panelsJSON = panels.map((p, i) => ({
    version: '8.17.0',
    type: 'visualization',
    gridData: p.grid,
    panelIndex: String(i + 1),
    embeddableConfig: { enhancements: {} },
    panelRefName: `panel_${i + 1}`,
  }));

  const references = panels.map((p, i) => ({
    name: `panel_${i + 1}`,
    type: 'visualization',
    id: p.vizId,
  }));

  const attributes = {
    title,
    description,
    panelsJSON: JSON.stringify(panelsJSON),
    optionsJSON: JSON.stringify({
      useMargins: true,
      syncColors: false,
      syncCursor: true,
      syncTooltips: false,
      hidePanelTitles: false,
    }),
    version: 1,
    timeRestore: false,
    kibanaSavedObjectMeta: {
      searchSourceJSON: JSON.stringify({ query: { query: '', language: 'kuery' }, filter: [] }),
    },
  };

  if (control) {
    const controlId = 'empresa-control';
    attributes.controlGroupInput = {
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
        [controlId]: {
          type: 'optionsListControl',
          order: 0,
          grow: true,
          width: 'medium',
          explicitInput: {
            id: controlId,
            dataViewId: control.dataViewId,
            fieldName: control.fieldName,
            title: control.title,
            selectedOptions: [],
            hideExclude: true,
            hideExistsQuery: false,
            existsSelected: false,
            exclude: false,
          },
        },
      }),
    };
    references.push({
      name: `controlGroup_${controlId}:panel_${controlId}DataView`,
      type: 'index-pattern',
      id: control.dataViewId,
    });
  }

  return {
    type: 'dashboard',
    id,
    attributes,
    references,
  };
}

function toNdjson(objects) {
  return objects.map((o) => JSON.stringify(o)).join('\n') + '\n';
}

// Exclui tipo venda_avulsa: histórico duplicado (TAP-201). Emit único = recordComandaFechada.
const bizQuery =
  'scope.name: "quiver-tap-business" AND NOT attributes.quiver.evento.tipo: "venda_avulsa"';
const perfQuery =
  'resource.attributes.service.name: "quiver-tap-api" AND resource.attributes.deployment.environment.name: "production"';

const negocioViz = [
  metricVis({
    id: 'quiver-tap-viz-neg-comandas-total',
    title: 'Comandas fechadas',
    description: 'Total de comandas fechadas no período (sem duplicata venda_avulsa)',
    dataViewId: 'quiver-metrics-prd',
    field: 'metrics.quiver.comandas.fechadas',
    customLabel: 'Comandas fechadas',
    query: bizQuery,
  }),
  metricVis({
    id: 'quiver-tap-viz-neg-vendas-total',
    title: 'Vendas (R$)',
    description: 'Soma do valor vendido em reais (centavos OTel / 100)',
    dataViewId: 'quiver-metrics-prd',
    field: 'quiver.vendas.valor_reais',
    customLabel: 'Vendas (R$)',
    query: bizQuery,
  }),
  metricVis({
    id: 'quiver-tap-viz-neg-tx-total',
    title: 'Transações',
    description: 'Total de transações de negócio registradas',
    dataViewId: 'quiver-metrics-prd',
    field: 'metrics.quiver.transacao.total',
    customLabel: 'Transações',
    query: bizQuery,
  }),
  lineVis({
    id: 'quiver-tap-viz-neg-comandas',
    title: 'Comandas no tempo',
    description: 'Comandas fechadas por empresa',
    dataViewId: 'quiver-metrics-prd',
    field: 'metrics.quiver.comandas.fechadas',
    customLabel: 'Comandas fechadas',
    splitField: 'attributes.cervejaria.slug',
    splitLabel: 'Empresa',
    query: bizQuery,
  }),
  lineVis({
    id: 'quiver-tap-viz-neg-vendas',
    title: 'Vendas no tempo (R$)',
    description: 'Valor vendido em reais por empresa',
    dataViewId: 'quiver-metrics-prd',
    field: 'quiver.vendas.valor_reais',
    customLabel: 'Vendas (R$)',
    splitField: 'attributes.cervejaria.slug',
    splitLabel: 'Empresa',
    query: bizQuery,
  }),
  lineVis({
    id: 'quiver-tap-viz-neg-transacoes',
    title: 'Transações no tempo',
    description: 'Transações por empresa',
    dataViewId: 'quiver-metrics-prd',
    field: 'metrics.quiver.transacao.total',
    customLabel: 'Transações',
    splitField: 'attributes.cervejaria.slug',
    splitLabel: 'Empresa',
    query: bizQuery,
  }),
];

const infraViz = [
  lineVis({
    id: 'quiver-tap-viz-inf-httpcheck',
    title: 'Healthchecks',
    description: 'Status HTTP check (1 = ok)',
    dataViewId: 'quiver-metrics-infra',
    field: 'metrics.httpcheck.status',
    metricType: 'avg',
    customLabel: 'Healthcheck (1=ok)',
    splitField: 'attributes.http.url',
    splitLabel: 'URL monitorada',
  }),
  lineVis({
    id: 'quiver-tap-viz-inf-cpu',
    title: 'CPU host (%)',
    description: 'Utilização de CPU do host (0–100%). Linha vermelha em 80%.',
    dataViewId: 'quiver-metrics-infra',
    field: 'quiver.system.cpu_pct',
    metricType: 'avg',
    customLabel: 'CPU host (%)',
    threshold: 80,
    yMax: 100,
  }),
  lineVis({
    id: 'quiver-tap-viz-inf-mem',
    title: 'Memória host (%)',
    description: 'Utilização de memória do host (0–100%). Linha vermelha em 80%.',
    dataViewId: 'quiver-metrics-infra',
    field: 'quiver.system.memory_pct',
    metricType: 'avg',
    customLabel: 'Memória host (%)',
    threshold: 80,
    yMax: 100,
  }),
];

const perfViz = [
  lineVis({
    id: 'quiver-tap-viz-perf-eventloop',
    title: 'Ocupação do Event loop (%)',
    description:
      'Quanto a fila do Node.js está ocupada (0–100%). Abaixo de ~50% = folgado; linha vermelha em 80% = risco de lentidão.',
    dataViewId: 'quiver-metrics-prd',
    field: 'quiver.nodejs.eventloop_pct',
    metricType: 'avg',
    customLabel: 'Ocupação (%)',
    query: perfQuery,
    threshold: 80,
    yMax: 100,
  }),
  lineVis({
    id: 'quiver-tap-viz-perf-cpu',
    title: 'CPU do processo (%)',
    description: 'CPU do processo da API PRD (0–100%). Linha vermelha em 80%.',
    dataViewId: 'quiver-metrics-prd',
    field: 'quiver.process.cpu_pct',
    metricType: 'avg',
    customLabel: 'CPU processo (%)',
    query: perfQuery,
    threshold: 80,
    yMax: 100,
  }),
  lineVis({
    id: 'quiver-tap-viz-perf-heap',
    title: 'Heap usado',
    description: 'Memória heap V8 da API PRD (bytes)',
    dataViewId: 'quiver-metrics-prd',
    field: 'metrics.v8js.memory.heap.used',
    metricType: 'avg',
    customLabel: 'Heap usado',
    query: perfQuery,
  }),
];

const dashNegocio = dashboard({
  id: 'quiver-tap-dash-negocio',
  title: 'Quiver Tap — Negócio',
  description:
    'Comandas, vendas (R$) e transações por empresa. Exclui evento venda_avulsa (histórico duplicado).',
  control: {
    dataViewId: 'quiver-metrics-prd',
    fieldName: 'attributes.cervejaria.slug',
    title: 'Empresa',
  },
  panels: [
    { vizId: 'quiver-tap-viz-neg-comandas-total', grid: { x: 0, y: 0, w: 16, h: 8, i: '1' } },
    { vizId: 'quiver-tap-viz-neg-vendas-total', grid: { x: 16, y: 0, w: 16, h: 8, i: '2' } },
    { vizId: 'quiver-tap-viz-neg-tx-total', grid: { x: 32, y: 0, w: 16, h: 8, i: '3' } },
    { vizId: 'quiver-tap-viz-neg-comandas', grid: { x: 0, y: 8, w: 24, h: 14, i: '4' } },
    { vizId: 'quiver-tap-viz-neg-vendas', grid: { x: 24, y: 8, w: 24, h: 14, i: '5' } },
    { vizId: 'quiver-tap-viz-neg-transacoes', grid: { x: 0, y: 22, w: 48, h: 14, i: '6' } },
  ],
});

const dashInfra = dashboard({
  id: 'quiver-tap-dash-infra',
  title: 'Quiver Tap — Infra',
  description: 'Healthchecks e recursos do host (collector EDOT)',
  panels: [
    { vizId: 'quiver-tap-viz-inf-httpcheck', grid: { x: 0, y: 0, w: 48, h: 14, i: '1' } },
    { vizId: 'quiver-tap-viz-inf-cpu', grid: { x: 0, y: 14, w: 24, h: 14, i: '2' } },
    { vizId: 'quiver-tap-viz-inf-mem', grid: { x: 24, y: 14, w: 24, h: 14, i: '3' } },
  ],
});

const dashPerf = dashboard({
  id: 'quiver-tap-dash-performance',
  title: 'Quiver Tap — Performance',
  description:
    'Saúde da API PRD: ocupação do Event loop (%), CPU do processo (%) e heap. Event loop = fila única do Node; >80% sustentado indica risco de lentidão.',
  panels: [
    { vizId: 'quiver-tap-viz-perf-eventloop', grid: { x: 0, y: 0, w: 24, h: 14, i: '1' } },
    { vizId: 'quiver-tap-viz-perf-cpu', grid: { x: 24, y: 0, w: 24, h: 14, i: '2' } },
    { vizId: 'quiver-tap-viz-perf-heap', grid: { x: 0, y: 14, w: 48, h: 14, i: '3' } },
  ],
});

const outFile = join(root, 'quiver-tap-dashboards-core.ndjson');
const objects = [...negocioViz, ...infraViz, ...perfViz, dashNegocio, dashInfra, dashPerf];
writeFileSync(outFile, toNdjson(objects), 'utf8');
console.log(`Wrote ${objects.length} objects -> ${outFile}`);
