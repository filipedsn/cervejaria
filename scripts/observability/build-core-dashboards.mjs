#!/usr/bin/env node
/**
 * TAP-199 — gera 3 dashboards Kibana (aggs clássicas, não TSVB):
 *   Negócio (filtro por empresa), Infra, Performance.
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'deploy', 'observability');
mkdirSync(root, { recursive: true });

function esc(obj) {
  return JSON.stringify(JSON.stringify(obj));
}

function lineVis({ id, title, description, dataViewId, field, metricType = 'sum', splitField = null, query = '' }) {
  const aggs = [
    {
      id: '1',
      enabled: true,
      type: metricType,
      schema: 'metric',
      params: metricType === 'count' ? {} : { field },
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
      },
    },
  ];
  if (splitField) {
    aggs.push({
      id: '3',
      enabled: true,
      type: 'terms',
      schema: 'group',
      params: { field: splitField, size: 10, orderBy: '1', order: 'desc', otherBucket: false },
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
          title: { text: title },
          scale: { type: 'linear', mode: 'normal' },
          labels: { show: true, rotate: 0, filter: false, truncate: 100 },
        },
      ],
      seriesParams: [
        {
          type: 'line',
          data: { id: '1', label: title },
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
      thresholdLine: { show: false, value: 10, width: 1, style: 'full', color: '#E7664C' },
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

function metricVis({ id, title, description, dataViewId, field, metricType = 'sum', query = '' }) {
  const visState = {
    title,
    type: 'metric',
    aggs: [
      {
        id: '1',
        enabled: true,
        type: metricType,
        schema: 'metric',
        params: metricType === 'count' ? {} : { field },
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

const bizQuery = 'scope.name: "quiver-tap-business"';
const perfQuery =
  'resource.attributes.service.name: "quiver-tap-api" AND resource.attributes.deployment.environment.name: "production"';

const negocioViz = [
  metricVis({
    id: 'quiver-tap-viz-neg-comandas-total',
    title: 'Negócio — Comandas (total)',
    description: 'Soma de comandas fechadas no período',
    dataViewId: 'quiver-metrics-prd',
    field: 'metrics.quiver.comandas.fechadas',
    query: bizQuery,
  }),
  metricVis({
    id: 'quiver-tap-viz-neg-vendas-total',
    title: 'Negócio — Vendas centavos (total)',
    description: 'Soma de valor vendido em centavos',
    dataViewId: 'quiver-metrics-prd',
    field: 'metrics.quiver.vendas.valor_centavos',
    query: bizQuery,
  }),
  metricVis({
    id: 'quiver-tap-viz-neg-tx-total',
    title: 'Negócio — Transações (total)',
    description: 'Soma de transações registradas',
    dataViewId: 'quiver-metrics-prd',
    field: 'metrics.quiver.transacao.total',
    query: bizQuery,
  }),
  lineVis({
    id: 'quiver-tap-viz-neg-comandas',
    title: 'Negócio — Comandas no tempo',
    description: 'Comandas fechadas por empresa',
    dataViewId: 'quiver-metrics-prd',
    field: 'metrics.quiver.comandas.fechadas',
    splitField: 'attributes.cervejaria.slug',
    query: bizQuery,
  }),
  lineVis({
    id: 'quiver-tap-viz-neg-vendas',
    title: 'Negócio — Vendas no tempo',
    description: 'Valor vendido (centavos) por empresa',
    dataViewId: 'quiver-metrics-prd',
    field: 'metrics.quiver.vendas.valor_centavos',
    splitField: 'attributes.cervejaria.slug',
    query: bizQuery,
  }),
  lineVis({
    id: 'quiver-tap-viz-neg-transacoes',
    title: 'Negócio — Transações no tempo',
    description: 'Transações por empresa',
    dataViewId: 'quiver-metrics-prd',
    field: 'metrics.quiver.transacao.total',
    splitField: 'attributes.cervejaria.slug',
    query: bizQuery,
  }),
];

const infraViz = [
  lineVis({
    id: 'quiver-tap-viz-inf-httpcheck',
    title: 'Infra — Healthchecks',
    description: 'Status HTTP check (1=ok)',
    dataViewId: 'quiver-metrics-infra',
    field: 'metrics.httpcheck.status',
    metricType: 'avg',
    splitField: 'attributes.http.url',
  }),
  lineVis({
    id: 'quiver-tap-viz-inf-cpu',
    title: 'Infra — CPU host',
    description: 'Utilização de CPU do host',
    dataViewId: 'quiver-metrics-infra',
    field: 'metrics.system.cpu.utilization',
    metricType: 'avg',
  }),
  lineVis({
    id: 'quiver-tap-viz-inf-mem',
    title: 'Infra — Memória host',
    description: 'Utilização de memória do host',
    dataViewId: 'quiver-metrics-infra',
    field: 'metrics.system.memory.utilization',
    metricType: 'avg',
  }),
];

const perfViz = [
  lineVis({
    id: 'quiver-tap-viz-perf-eventloop',
    title: 'Performance — Event loop',
    description: 'Utilização do event loop Node.js (API PRD)',
    dataViewId: 'quiver-metrics-prd',
    field: 'metrics.nodejs.eventloop.utilization',
    metricType: 'avg',
    query: perfQuery,
  }),
  lineVis({
    id: 'quiver-tap-viz-perf-cpu',
    title: 'Performance — CPU processo',
    description: 'CPU do processo da API PRD',
    dataViewId: 'quiver-metrics-prd',
    field: 'metrics.process.cpu.utilization',
    metricType: 'avg',
    query: perfQuery,
  }),
  lineVis({
    id: 'quiver-tap-viz-perf-heap',
    title: 'Performance — Heap V8',
    description: 'Heap usado da API PRD',
    dataViewId: 'quiver-metrics-prd',
    field: 'metrics.v8js.memory.heap.used',
    metricType: 'avg',
    query: perfQuery,
  }),
];

const dashNegocio = dashboard({
  id: 'quiver-tap-dash-negocio',
  title: 'Quiver Tap — Negócio',
  description: 'Comandas, vendas e transações por empresa (attributes.cervejaria.slug)',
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
  description: 'Event loop, CPU e heap da API PRD',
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
void esc;
