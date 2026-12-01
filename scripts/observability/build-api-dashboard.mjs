#!/usr/bin/env node
/**
 * TAP-202 — dashboard Kibana "Quiver Tap — API" a partir de traces OTel.
 * Latência p95, volume, erros 5xx e top rotas (sem health/ready).
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'deploy', 'observability');
mkdirSync(root, { recursive: true });

/** Data view id existente no Kibana PRD (Quiver Tap Traces PRD). */
const TRACES_DV = '0c31acd1-19ef-4670-8828-c762f87ba79a';

const apiQuery =
  'kind: "Server" AND service.name: "quiver-tap-api" AND url.path: /api* AND NOT url.path: "/api/health" AND NOT url.path: "/api/ready"';
const api5xxQuery = `${apiQuery} AND attributes.http.response.status_code >= 500`;

function searchSource(query) {
  return {
    indexRefName: 'kibanaSavedObjectMeta.searchSourceJSON.index',
    query: { query, language: 'kuery' },
    filter: [],
  };
}

function refs(dataViewId) {
  return [
    {
      name: 'kibanaSavedObjectMeta.searchSourceJSON.index',
      type: 'index-pattern',
      id: dataViewId,
    },
  ];
}

function metricVis({ id, title, description, query, field = null, metricType = 'count', customLabel = null }) {
  const label = customLabel || title;
  const metricParams =
    metricType === 'count'
      ? { customLabel: label }
      : metricType === 'percentiles'
        ? { field, percents: [95], customLabel: label }
        : { field, customLabel: label };

  const visState = {
    title,
    type: 'metric',
    aggs: [
      {
        id: '1',
        enabled: true,
        type: metricType,
        schema: 'metric',
        params: metricParams,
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
        style: { bgFill: '#000', bgColor: false, labelColor: false, subText: '', fontSize: 36 },
      },
    },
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
      kibanaSavedObjectMeta: { searchSourceJSON: JSON.stringify(searchSource(query)) },
    },
    references: refs(TRACES_DV),
  };
}

function lineVis({
  id,
  title,
  description,
  query,
  field = null,
  metricType = 'count',
  customLabel = null,
  threshold = null,
  yMax = null,
}) {
  const label = customLabel || title;
  const metricParams =
    metricType === 'count'
      ? { customLabel: label }
      : metricType === 'percentiles'
        ? { field, percents: [95], customLabel: label }
        : { field, customLabel: label };

  const visState = {
    title,
    type: 'line',
    aggs: [
      {
        id: '1',
        enabled: true,
        type: metricType,
        schema: 'metric',
        params: metricParams,
      },
      {
        id: '2',
        enabled: true,
        type: 'date_histogram',
        schema: 'segment',
        params: {
          field: '@timestamp',
          calendar_interval: 'auto',
          min_doc_count: 0,
          customInterval: '2h',
          timeRangeMode: 'extended_bounds',
          customLabel: 'Tempo',
        },
      },
    ],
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
          title: { text: label },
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
          data: { id: '1', label },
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

  return {
    type: 'visualization',
    id,
    attributes: {
      title,
      description,
      visState: JSON.stringify(visState),
      uiStateJSON: '{}',
      version: 1,
      kibanaSavedObjectMeta: { searchSourceJSON: JSON.stringify(searchSource(query)) },
    },
    references: refs(TRACES_DV),
  };
}

function tableVis({ id, title, description, query, metricType, field, splitField, customLabel, splitLabel, order = 'desc' }) {
  const label = customLabel || title;
  const metricParams =
    metricType === 'count'
      ? { customLabel: label }
      : metricType === 'percentiles'
        ? { field, percents: [95], customLabel: label }
        : { field, customLabel: label };

  // Percentiles order key is "1.95" in Kibana classic tables.
  const orderBy = metricType === 'percentiles' ? '1.95' : '1';

  const visState = {
    title,
    type: 'table',
    aggs: [
      {
        id: '1',
        enabled: true,
        type: metricType,
        schema: 'metric',
        params: metricParams,
      },
      {
        id: '2',
        enabled: true,
        type: 'terms',
        schema: 'bucket',
        params: {
          field: splitField,
          size: 15,
          orderBy,
          order,
          otherBucket: false,
          customLabel: splitLabel || 'Rota',
        },
      },
    ],
    params: {
      perPage: 15,
      showPartialRows: false,
      showMetricsAtAllLevels: false,
      sort: { columnIndex: null, direction: null },
      showTotal: false,
      totalFunc: 'sum',
      percentageCol: '',
    },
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
      kibanaSavedObjectMeta: { searchSourceJSON: JSON.stringify(searchSource(query)) },
    },
    references: refs(TRACES_DV),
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
    const controlId = 'rota-control';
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

  return { type: 'dashboard', id, attributes, references };
}

const viz = [
  metricVis({
    id: 'quiver-tap-viz-api-req-total',
    title: 'Requisições',
    description: 'Total de spans HTTP server /api* (sem health/ready)',
    query: apiQuery,
    metricType: 'count',
    customLabel: 'Requisições',
  }),
  metricVis({
    id: 'quiver-tap-viz-api-p95',
    title: 'Latência p95 (ms)',
    description: 'Percentil 95 da latência em ms (alerta PRD: >1000 ms)',
    query: apiQuery,
    field: 'quiver.http.duration_ms',
    metricType: 'percentiles',
    customLabel: 'Latência p95 (ms)',
  }),
  metricVis({
    id: 'quiver-tap-viz-api-5xx',
    title: 'Erros 5xx',
    description: 'Quantidade de respostas HTTP >= 500',
    query: api5xxQuery,
    metricType: 'count',
    customLabel: 'Erros 5xx',
  }),
  lineVis({
    id: 'quiver-tap-viz-api-req-time',
    title: 'Requisições no tempo',
    description: 'Volume de chamadas /api no período',
    query: apiQuery,
    metricType: 'count',
    customLabel: 'Requisições',
  }),
  lineVis({
    id: 'quiver-tap-viz-api-p95-time',
    title: 'Latência p95 no tempo (ms)',
    description: 'p95 em ms; linha vermelha = limiar do alerta (1000 ms)',
    query: apiQuery,
    field: 'quiver.http.duration_ms',
    metricType: 'percentiles',
    customLabel: 'Latência p95 (ms)',
    threshold: 1000,
  }),
  lineVis({
    id: 'quiver-tap-viz-api-5xx-time',
    title: 'Erros 5xx no tempo',
    description: 'Contagem de status >= 500 ao longo do tempo',
    query: api5xxQuery,
    metricType: 'count',
    customLabel: 'Erros 5xx',
  }),
  tableVis({
    id: 'quiver-tap-viz-api-top-slow',
    title: 'Top rotas mais lentas (p95)',
    description: 'Rotas /api com maior p95 (IDs normalizados para :id)',
    query: apiQuery,
    metricType: 'percentiles',
    field: 'quiver.http.duration_ms',
    splitField: 'quiver.http.route_template',
    customLabel: 'Latência p95 (ms)',
    splitLabel: 'Rota',
  }),
  tableVis({
    id: 'quiver-tap-viz-api-top-errors',
    title: 'Top rotas com erros 5xx',
    description: 'Rotas com mais respostas >= 500',
    query: api5xxQuery,
    metricType: 'count',
    splitField: 'quiver.http.route_template',
    customLabel: 'Erros 5xx',
    splitLabel: 'Rota',
  }),
];

const dash = dashboard({
  id: 'quiver-tap-dash-api',
  title: 'Quiver Tap — API',
  description:
    'Performance HTTP das rotas /api que o front consome (traces OTel). Exclui /api/health e /api/ready. Latência em ms; alerta p95 alinhado a 1000 ms.',
  control: {
    dataViewId: TRACES_DV,
    fieldName: 'quiver.http.route_template',
    title: 'Rota',
  },
  panels: [
    { vizId: 'quiver-tap-viz-api-req-total', grid: { x: 0, y: 0, w: 16, h: 8, i: '1' } },
    { vizId: 'quiver-tap-viz-api-p95', grid: { x: 16, y: 0, w: 16, h: 8, i: '2' } },
    { vizId: 'quiver-tap-viz-api-5xx', grid: { x: 32, y: 0, w: 16, h: 8, i: '3' } },
    { vizId: 'quiver-tap-viz-api-req-time', grid: { x: 0, y: 8, w: 24, h: 12, i: '4' } },
    { vizId: 'quiver-tap-viz-api-p95-time', grid: { x: 24, y: 8, w: 24, h: 12, i: '5' } },
    { vizId: 'quiver-tap-viz-api-5xx-time', grid: { x: 0, y: 20, w: 48, h: 12, i: '6' } },
    { vizId: 'quiver-tap-viz-api-top-slow', grid: { x: 0, y: 32, w: 24, h: 14, i: '7' } },
    { vizId: 'quiver-tap-viz-api-top-errors', grid: { x: 24, y: 32, w: 24, h: 14, i: '8' } },
  ],
});

const objects = [...viz, dash];
const outFile = join(root, 'quiver-tap-dashboards-api.ndjson');
writeFileSync(outFile, objects.map((o) => JSON.stringify(o)).join('\n') + '\n', 'utf8');
console.log(`Wrote ${objects.length} objects -> ${outFile}`);
