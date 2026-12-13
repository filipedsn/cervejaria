/**
 * TAP-209 — trava do catálogo de alertas: nenhuma regra pode existir sem chegar ao Telegram.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { resolveAlertCopy } from '../../src/lib/observability-alert-copy.js';
import { ALERT_EVENTS_INDEX, HEARTBEAT_RULE, RETIRED_RULES, alertRules, barParadoEsql, hasExplicitAlertCopy, type Ns } from './kibana-alerts.js';

const root = join(import.meta.dirname, '..', '..', '..');
const NS: Ns[] = ['dev', 'prd'];

describe('catálogo de alertas do Kibana', () => {
  for (const ns of NS) {
    const rules = alertRules(ns, root, 'conn-1');

    it(`${ns}: toda regra tem texto próprio no Telegram (RULE_COPY)`, () => {
      const sem = rules.map((r) => r.body.name).filter((n) => !hasExplicitAlertCopy(n));
      assert.deepEqual(sem, []);
    });

    it(`${ns}: campos numéricos da trilha passam por TO_DOUBLE (índices antigos com outro tipo não quebram a regra)`, () => {
      for (const campo of ['app.caixa.divergencia', 'app.pedido.tempo_preparo_min']) {
        const usam = rules.filter((r) => String(r.body.params.esqlQuery?.esql ?? '').includes(campo));
        assert.ok(usam.length > 0, `nenhuma regra lê ${campo}`);
        for (const r of usam) {
          const esql = String(r.body.params.esqlQuery?.esql);
          const usos = esql.split(campo).length - 1;
          const convertidos = esql.split(`TO_DOUBLE(${campo})`).length - 1;
          assert.equal(convertidos, usos, `${r.body.name}: ${campo} sem TO_DOUBLE`);
        }
      }
    });

    it(`${ns}: toda regra grava no índice que o poller lê`, () => {
      for (const r of rules) {
        const matched = r.body.actions.filter((a) => a.group === 'query matched' && a.id === 'conn-1');
        assert.equal(matched.length, 1, r.body.name);
        const doc = matched[0]!.params.documents[0]!;
        assert.equal(doc.ruleName, '{{rule.name}}', r.body.name);
        assert.equal(doc.alertState, 'active', r.body.name);
        assert.equal(doc.environment, ns, r.body.name);
        assert.equal(doc.alertId, '{{alert.id}}', r.body.name);
        if (r.body.params.searchType === 'esqlQuery') assert.equal(doc.rows, '{{context.hits}}', r.body.name);
      }
    });

    it(`${ns}: nomes únicos, ligados e do ambiente certo`, () => {
      const names = rules.map((r) => r.body.name);
      assert.equal(new Set(names).size, names.length);
      for (const r of rules) {
        assert.equal(r.body.enabled, true, r.body.name);
        assert.ok(r.body.name.endsWith(`-${ns}`), r.body.name);
        assert.ok(r.body.name.startsWith('quiver-tap-'), r.body.name);
      }
    });

    it(`${ns}: nenhuma regra aposentada volta`, () => {
      const names = new Set(rules.map((r) => r.body.name));
      assert.deepEqual(RETIRED_RULES.filter((n) => names.has(n)), []);
    });

    it(`${ns}: "recuperado" só para crítico/alto que não seja evento`, () => {
      for (const r of rules) {
        const copy = resolveAlertCopy(r.body.name);
        const recovered = r.body.actions.some((a) => a.group === 'recovered');
        assert.equal(recovered, (copy.severity === 'critical' || copy.severity === 'high') && !copy.kind, r.body.name);
      }
    });

    it(`${ns}: o batimento roda a cada execução; os demais avisam uma vez por alerta`, () => {
      const hb = rules.find((r) => r.body.name === HEARTBEAT_RULE(ns));
      assert.ok(hb, 'regra de batimento ausente');
      assert.equal(resolveAlertCopy(hb.body.name).kind, 'heartbeat');
      for (const r of rules) {
        const notify = r.body.actions.find((a) => a.group === 'query matched')!.frequency.notify_when;
        assert.equal(notify, r === hb ? 'onActiveAlert' : 'onActionGroupChange', r.body.name);
      }
    });

    it(`${ns}: consultas não cruzam ambientes`, () => {
      const other = ns === 'dev' ? 'otel-prd' : 'otel-dev';
      for (const r of rules) {
        const text = JSON.stringify(r.body.params);
        assert.ok(!text.includes(other), `${r.body.name} lê ${other}`);
      }
    });
  }

  it('cobre o que a operação pediu (saúde, VPS, erros, caixa)', () => {
    const prd = new Set(alertRules('prd', root, 'c').map((r) => r.body.name));
    for (const base of ['api-ready-down', 'public-ready-down', 'cpu-alta', 'memoria-alta', 'rede-alta', 'disk-high', 'acao-5xx', 'recusa-em-serie', 'ui-error-surge', 'caixa-movimento', 'caixa-esquecido', 'caixa-divergencia', 'backup-uploads-missing', 'backup-elastic-missing', 'backup-elastic-failed']) {
      assert.ok(prd.has(`quiver-tap-${base}-prd`), base);
    }
  });

  it('bar-parado: só a equipe conta como movimento, e bar com o caixa fechado não avisa', () => {
    const esql = barParadoEsql('logs-functional.otel-prd').replace(/\s+/g, ' ');
    // 12/12/2026: consulta recusada no portal rearmou o alerta de um bar fechado (5 avisos falsos no sábado).
    assert.match(esql, /http\.response\.status_code < 400 AND NOT STARTS_WITH\(app\.action\.name, "portal\."\)/);
    // Compara com a mesma faixa da noite, não com qualquer registro do dia.
    assert.match(esql, /acoes_semana_passada = COUNT\(\*\) WHERE escrita AND semana_passada AND minuto >= 1125 AND minuto <= 1320/);
    assert.match(esql, /NOT \(caixas_fechados > 0 AND caixas_fechados >= caixas_em_uso\)/);
    // Conta pendente traz a sessão de outro dia: não pode contar como caixa em uso.
    assert.match(esql, /caixas_em_uso = COUNT_DISTINCT\(app\.entity\.caixa_sessao\) WHERE @timestamp >= turno AND app\.action\.name IN \("caixa\.abrir", "caixa\.fechar", "comanda\.abrir"\)/);
    for (const ns of NS) {
      const rule = alertRules(ns, root, 'c').find((r) => r.body.name === `quiver-tap-bar-parado-${ns}`);
      assert.match(String(rule?.body.params.esqlQuery?.esql), /EVAL agora = NOW\(\)/, ns);
    }
  });

  it('índices de eventos separados por ambiente', () => {
    assert.notEqual(ALERT_EVENTS_INDEX.dev, ALERT_EVENTS_INDEX.prd);
    assert.equal(ALERT_EVENTS_INDEX.prd, 'quiver-tap-alert-events');
  });
});
