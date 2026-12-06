import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { FIELD_DICTIONARY } from '../../src/lib/functional/field-dictionary.js';
import { dashboards } from './kibana-dashboards.js';
import { ABAS_AO_VIVO, ACOES_ID, ALERTAS_ID, AO_VIVO_ID, alertDataView, alertDataViewId, dataViewId, discoverFields, discoverNdjson, discoverSessions } from './kibana-discover.js';

describe('buscas do Discover da trilha (TAP-209)', () => {
  for (const ns of ['dev', 'prd'] as const) {
    it(`${ns}: ids, título e data view só do próprio ambiente`, () => {
      const all = discoverSessions(ns);
      assert.deepEqual(all.map((s) => s.id), [AO_VIVO_ID(ns), ACOES_ID(ns), ALERTAS_ID(ns)]);
      const outro = ns === 'dev' ? 'prd' : 'dev';
      for (const s of all) {
        assert.ok(!JSON.stringify(s).includes(`-${outro}`), `${s.id} cita o outro ambiente`);
        assert.deepEqual(s.references.map((r) => r.id), [s.id === ALERTAS_ID(ns) ? alertDataViewId(ns) : dataViewId(ns)]);
        assert.match(s.attributes.title, new RegExp(ns.toUpperCase()));
      }
    });

    it(`${ns}: toda coluna das buscas está no dicionário de campos (vira rótulo no Kibana)`, () => {
      const dicionario = new Set(FIELD_DICTIONARY.map((f) => f.field));
      for (const campo of discoverFields(ns)) assert.ok(dicionario.has(campo), `${campo} não está no dicionário`);
    });

    it(`${ns}: os dashboards só citam buscas que este módulo cria`, () => {
      const ids = new Set(discoverSessions(ns).map((s) => s.id));
      for (const d of dashboards(ns)) {
        for (const ref of JSON.stringify(d.body).matchAll(/"ref_id":"([^"]+)"/g)) assert.ok(ids.has(ref[1]!), `${d.id} usa ${ref[1]}`);
      }
    });
  }

  it('Operação ao vivo: aba principal sem consultas automáticas; "Tudo" sem filtro; 6 abas', () => {
    assert.deepEqual(ABAS_AO_VIVO.map((a) => a.id), ['ao-vivo', 'caixas', 'cozinha', 'erros', 'cancelamentos', 'tudo']);
    assert.match(ABAS_AO_VIVO[0].query, /not attributes\.http\.request\.method : "GET"/);
    assert.equal(ABAS_AO_VIVO.at(-1)!.query, '');
    const tab = discoverSessions('prd')[0]!.attributes.tabs[0]!.attributes;
    assert.deepEqual(tab.refreshInterval, { pause: false, value: 30_000 });
    assert.deepEqual(tab.timeRange, { from: 'now-6h', to: 'now' });
  });

  it('ndjson do _import: uma linha por busca, tipo search', () => {
    const linhas = discoverNdjson('dev').trim().split('\n').map((l) => JSON.parse(l) as { type: string; id: string });
    assert.deepEqual(linhas.map((l) => [l.type, l.id]), [['search', AO_VIVO_ID('dev')], ['search', ACOES_ID('dev')], ['search', ALERTAS_ID('dev')]]);
  });

  it('Alertas enviados: data view do índice de alertas do próprio ambiente, sem o batimento', () => {
    assert.equal(alertDataView('prd').title, 'quiver-tap-alert-events');
    assert.equal(alertDataView('dev').title, 'quiver-tap-alert-events-dev');
    const tab = discoverSessions('prd').find((s) => s.id === ALERTAS_ID('prd'))!.attributes.tabs[0]!.attributes;
    assert.match(String((tab.kibanaSavedObjectMeta as { searchSourceJSON: string }).searchSourceJSON), /not delivery : \\"heartbeat\\"/);
    assert.ok((tab.columns as string[]).includes('delivery'));
  });
});
