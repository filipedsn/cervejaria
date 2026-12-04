import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildJourneyObjects,
  dashboardId,
  dataViewId,
  main,
  toNdjson,
  VITAL_LABEL_FIELD,
  VITAL_LABELS,
} from './jornada-kibana.mjs';

test('buildJourneyObjects: data view, 4 buscas, 8 lens, mapa e dashboard por ambiente', () => {
  for (const env of ['dev', 'prd']) {
    const objects = buildJourneyObjects(env);
    const byType = (type) => objects.filter((object) => object.type === type);
    assert.equal(byType('index-pattern').length, 1);
    assert.equal(byType('index-pattern')[0].attributes.title, `logs-audit*.otel-${env}`);
    assert.equal(byType('search').length, 4);
    assert.equal(byType('lens').length, 8);
    assert.equal(byType('map').length, 1);
    assert.equal(byType('dashboard').length, 1);
    assert.ok(objects.every((object) => object.id.includes(`-${env}`)), 'ids nunca cruzam ambientes');
    const other = env === 'dev' ? 'prd' : 'dev';
    assert.ok(!JSON.stringify(objects).includes(`otel-${other}`), 'nenhuma referencia ao outro ambiente');
  }
});

test('buildJourneyObjects: toda referencia aponta para um objeto gerado', () => {
  const objects = buildJourneyObjects('dev');
  const ids = new Set(objects.map((object) => `${object.type}/${object.id}`));
  for (const object of objects) {
    for (const reference of object.references) {
      assert.ok(ids.has(`${reference.type}/${reference.id}`), `${object.id} -> ${reference.type}/${reference.id}`);
    }
  }
  const dashboard = objects.find((object) => object.id === dashboardId('dev'));
  const panels = JSON.parse(dashboard.attributes.panelsJSON);
  const panelRefs = dashboard.references.filter((reference) => reference.name.startsWith('panel_'));
  const controlRefs = dashboard.references.filter((reference) => reference.name.startsWith('controlGroup_'));
  assert.equal(panels.length, panelRefs.length);
  assert.deepEqual(panels.map((panel) => panel.panelRefName), panelRefs.map((reference) => reference.name));
  assert.equal(controlRefs.length, 2, 'filtros Quem e Onde (tela)');
  assert.ok(dashboard.attributes.controlGroupInput.panelsJSON.includes('Onde (tela)'));
});

test('buildJourneyObjects: paineis usam os campos emitidos pela auditoria', () => {
  const serialized = JSON.stringify(buildJourneyObjects('dev'));
  for (const field of [
    'attributes.user.id', 'attributes.user.name', 'attributes.ui.route', 'attributes.ui.vital.value',
    'attributes.ui.search.term', 'attributes.client.geo.location', 'attributes.client.geo.city_name',
    'attributes.metadata.operation', 'attributes.metadata.intent.summary',
    'attributes.metadata.context.clienteNome', 'attributes.metadata.context.clienteTelefone',
    'attributes.error.message', 'attributes.metadata.kind', 'attributes.metadata.scenario',
  ]) {
    assert.ok(serialized.includes(field), field);
  }
  const objects = buildJourneyObjects('dev');
  const map = objects.find((object) => object.type === 'map');
  const layers = JSON.parse(map.attributes.layerListJSON);
  assert.equal(layers.find((layer) => layer.id === 'cidades').sourceDescriptor.geoField, 'attributes.client.geo.location');
  const mapState = JSON.parse(map.attributes.mapStateJSON);
  assert.equal(mapState.center.lat, -20.30);
  assert.equal(mapState.center.lon, -40.30);
  assert.equal(mapState.zoom, 11);
  const timeline = objects.find((object) => object.id === 'quiver-tap-jornada-dev-linha-tempo');
  assert.ok(timeline, 'busca linha do tempo');
  assert.match(timeline.attributes.kibanaSavedObjectMeta.searchSourceJSON, /ui\.submit/);
  assert.deepEqual(timeline.attributes.columns.slice(0, 5), [
    '@timestamp',
    'attributes.user.name',
    'attributes.metadata.operation',
    'attributes.metadata.intent.summary',
    'attributes.ui.route',
  ]);
  const dataView = objects.find((object) => object.type === 'index-pattern');
  const fieldAttrs = JSON.parse(dataView.attributes.fieldAttrs);
  assert.equal(fieldAttrs['attributes.ui.route'].customLabel, 'Onde (tela)');
  assert.equal(fieldAttrs['attributes.user.name'].customLabel, 'Quem');
  assert.equal(fieldAttrs['attributes.event.outcome'].customLabel, 'Status');
  const runtime = JSON.parse(dataView.attributes.runtimeFieldMap);
  assert.equal(runtime[VITAL_LABEL_FIELD].type, 'keyword');
  assert.match(runtime[VITAL_LABEL_FIELD].script.source, /Largest Contentful Paint/);
  const vitals = objects.find((object) => object.id === 'quiver-tap-jornada-dev-web-vitals-p75');
  assert.equal(vitals.attributes.state.datasourceStates.formBased.layers.l1.columns.c2.sourceField, VITAL_LABEL_FIELD);
  assert.match(vitals.attributes.description, /LCP=/);
  assert.ok(VITAL_LABELS.INP.includes('interacao'));
  const dashboard = objects.find((object) => object.id === dashboardId('dev'));
  const panels = JSON.parse(dashboard.attributes.panelsJSON);
  const mapPanel = panels.find((panel) => panel.type === 'map');
  const vitalsPanel = panels.find((panel) => panel.panelRefName === dashboard.references.find((r) => r.id === vitals.id)?.name);
  assert.equal(mapPanel.gridData.w, 48);
  assert.equal(vitalsPanel.gridData.y, mapPanel.gridData.y + mapPanel.gridData.h);
  assert.equal(vitalsPanel.gridData.w, 48);
});

test('main: valida ambiente e argumentos; sem --write so imprime', () => {
  assert.throws(() => main(['--env', 'stg']), /--env dev ou --env prd/);
  assert.throws(() => main(['--env', 'dev', '--x']), /Argumento desconhecido/);
  const lines = [];
  main(['--env', 'dev'], { log: (line) => lines.push(line) });
  assert.equal(lines.length, 1);
  assert.equal(lines[0], toNdjson(buildJourneyObjects('dev')));
  assert.equal(dataViewId('dev'), 'quiver-tap-audit-dev');
  for (const line of lines[0].trim().split('\n')) JSON.parse(line);
});
