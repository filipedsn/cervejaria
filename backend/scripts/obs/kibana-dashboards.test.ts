import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { BUSINESS_METRIC_FIELDS, FUNCTIONAL_DASHBOARD_FIELDS } from '../../../scripts/observability/rebuild-platform.mjs';
import { dashboards, esqlEscape, esqlQueries, lookupDocs } from './kibana-dashboards.js';
import { assertTargetHosts, LOOKUP_SETTINGS, mappingFieldPaths, missingMappingProperties } from './kibana-dashboards-apply.js';

/**
 * Campos da trilha que toda ação grava (não precisam estar no template). Qualquer outro campo
 * lido pelos painéis precisa estar em FUNCTIONAL_DASHBOARD_FIELDS, senão o painel quebra enquanto
 * o primeiro evento daquele tipo não chega.
 */
const SEMPRE_PRESENTES = new Set([
  'attributes.app.action.name', 'attributes.app.action.result', 'attributes.app.action.duration_ms',
  'attributes.app.database.query_count', 'attributes.app.consulta.automatica',
  'attributes.http.response.status_code', 'attributes.cervejaria.id', 'attributes.user.id',
  'attributes.user.name', 'attributes.empresa.name', 'attributes.ui.screen',
]);

const campos = (q: string, prefixo: RegExp) => [...q.matchAll(prefixo)].map((m) => m[0]);

describe('dashboards do Kibana (TAP-209)', () => {
  for (const ns of ['dev', 'prd'] as const) {
    it(`${ns}: 4 dashboards e o guia, ids e links só do próprio ambiente`, () => {
      const all = dashboards(ns);
      assert.deepEqual(all.map((d) => d.id), ['operacao', 'atendimento', 'negocio', 'saude', 'guia'].map((d) => `quiver-tap-${d}-${ns}`));
      const outro = ns === 'dev' ? 'prd' : 'dev';
      for (const d of all) {
        const json = JSON.stringify(d.body);
        assert.ok(!json.includes(`-${outro}"`) && !json.includes(`otel-${outro}`), `${d.id} cita o outro ambiente`);
        assert.ok(d.body.title.endsWith(`(${ns.toUpperCase()})`));
      }
    });

    it(`${ns}: campos ocasionais da trilha e métricas de negócio estão nos templates`, () => {
      const noTemplate = new Set(Object.keys(FUNCTIONAL_DASHBOARD_FIELDS).map((k) => `attributes.${k}`));
      const metricas = new Set(BUSINESS_METRIC_FIELDS.map((f: string) => `metrics.${f}`));
      for (const d of dashboards(ns)) {
        for (const { titulo, query } of esqlQueries(d.body)) {
          if (query.includes('FROM logs-functional')) {
            for (const c of campos(query, /attributes\.[a-z_]+(?:\.[a-z_]+)+/g)) {
              assert.ok(SEMPRE_PRESENTES.has(c) || noTemplate.has(c), `${d.id} · ${titulo}: ${c} fora do template`);
            }
          }
          if (query.includes('FROM metrics-generic')) {
            for (const c of campos(query, /metrics\.quiver\.[a-z_]+(?:\.[a-z_]+)+/g)) assert.ok(metricas.has(c), `${d.id} · ${titulo}: ${c} fora do template`);
          }
        }
      }
    });
  }

  it('painéis de backups, contêineres e analista só em PRD', () => {
    const saude = (ns: 'dev' | 'prd') => JSON.stringify(dashboards(ns).find((d) => d.id.startsWith('quiver-tap-saude'))!.body);
    assert.ok(saude('prd').includes('logs-backup_status') && !saude('dev').includes('logs-backup_status'));
  });

  it('identificador com acento ganha crase fora de texto entre aspas', () => {
    assert.equal(esqlEscape('STATS Ações = COUNT() | WHERE x == "Ações"'), 'STATS `Ações` = COUNT() | WHERE x == "Ações"');
    assert.equal(esqlEscape('KEEP `Ação`'), 'KEEP `Ação`');
  });

  it('tradução das ações sem código repetido', () => {
    const docs = lookupDocs();
    assert.ok(docs.length > 100);
    assert.equal(new Set(docs.map((d) => d.acao)).size, docs.length);
  });

  it('DEV exige host local e PRD recusa host local', () => {
    assert.doesNotThrow(() => assertTargetHosts('dev', ['http://localhost:9200']));
    assert.throws(() => assertTargetHosts('dev', ['https://kibana.exemplo.com']));
    assert.throws(() => assertTargetHosts('prd', ['http://127.0.0.1:5601']));
    assert.doesNotThrow(() => assertTargetHosts('prd', ['https://kibana.exemplo.com']));
  });
});

describe('campos dos painéis no índice de escrita (aditivo)', () => {
  const mapping = {
    properties: {
      attributes: { type: 'passthrough', priority: 20, dynamic: 'true', properties: { 'app.caixa.divergencia': { type: 'float' }, 'app.caixa.esperado': { type: 'float' } } },
      metrics: { type: 'passthrough', priority: 10, properties: { 'quiver.vendas.valor_centavos': { type: 'double' } } },
    },
  };

  it('lista os caminhos completos que a API _mapping/field devolve', () => {
    assert.deepEqual(mappingFieldPaths(mapping), ['attributes.app.caixa.divergencia', 'attributes.app.caixa.esperado', 'metrics.quiver.vendas.valor_centavos']);
  });

  it('só envia o que falta e nunca tenta mudar o tipo de campo já gravado', () => {
    // divergencia já existe no índice (mesmo que como long): não entra no PUT, que falharia.
    const faltando = missingMappingProperties(mapping, new Set(['attributes.app.caixa.divergencia', 'metrics.quiver.vendas.valor_centavos']));
    assert.deepEqual(faltando, {
      properties: { attributes: { type: 'passthrough', priority: 20, dynamic: 'true', properties: { 'app.caixa.esperado': { type: 'float' } } } },
    });
  });

  it('nada a enviar quando o índice já tem todos os campos', () => {
    assert.equal(missingMappingProperties(mapping, new Set(mappingFieldPaths(mapping))), null);
  });
});

describe('índice de tradução das ações', () => {
  it('é lookup e sem réplica (Elastic de um nó: réplica nunca alocada deixa o cluster amarelo)', () => {
    assert.equal(LOOKUP_SETTINGS['index.mode'], 'lookup');
    assert.equal(LOOKUP_SETTINGS['index.number_of_replicas'], 0);
  });
});
