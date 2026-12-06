/**
 * TAP-209 — mensagens das regras ES|QL, resumo diário e batimento do Kibana.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';

import { buildDailyDigest, digestDue, heartbeatStale, isHeartbeatRule } from './alert-digest.js';
import { loadAlertPollerState, type AlertPollerState } from './alert-poller-state.js';
import { pollOnce } from './kibana-alert-poller.js';
import { formatObservabilityAlertTelegramText } from './observability-alert-format.js';
import { parseAlertRows, rowDetailLines } from './observability-alert-rows.js';

const hit = (source: Record<string, unknown>) => JSON.stringify({ _id: 'esql_query_document', _index: '', _source: source });
const empty = { processedAlertIds: [], lastPollIso: '2026-12-04T00:00:00.000Z' } as unknown as AlertPollerState;

describe('linhas das regras ES|QL', () => {
  it('lê uma linha, várias linhas coladas e lista; nunca lança', () => {
    assert.deepEqual(parseAlertRows({ rows: hit({ bar: 'A' }) }), [{ bar: 'A' }]);
    assert.equal(parseAlertRows({ rows: `${hit({ bar: 'A' })},${hit({ bar: 'B' })}` }).length, 2);
    assert.equal(parseAlertRows({ rows: [{ _source: { bar: 'A' } }] }).length, 1);
    assert.deepEqual(parseAlertRows({ rows: '{quebrado' }), []);
    assert.deepEqual(parseAlertRows(undefined), []);
  });

  it('detalha erro 5xx com empresa e ação', () => {
    const lines = rowDetailLines('quiver-tap-acao-5xx-prd', [{ bar: 'Bar X', acao: 'caixa.fechar', vezes: '3', pessoas: '2', erro: 'db' }]);
    assert.ok(lines.includes('Empresa: Bar X'));
    assert.ok(lines.some((l) => l.startsWith('Ação:') && l.includes('caixa.fechar')));
    assert.ok(lines.includes('Vezes: 3 (2 pessoa(s))'));
  });

  it('limita a 5 linhas', () => {
    const rows = Array.from({ length: 7 }, (_, i) => ({ bar: `Bar ${i}`, diferenca: 60 }));
    const lines = rowDetailLines('quiver-tap-caixa-divergencia-dev', rows);
    assert.equal(lines.filter((l) => l.startsWith('Empresa:')).length, 5);
    assert.equal(lines.at(-1), '… e mais 2');
  });
});

describe('texto do Telegram', () => {
  it('abertura de caixa vira aviso curto de operação', () => {
    const text = formatObservabilityAlertTelegramText({
      ruleName: 'quiver-tap-caixa-movimento-prd',
      alertState: 'active',
      raw: { rows: hit({ acao: 'caixa.abrir', bar: 'Bar <X>', quando: '2026-12-04T21:05:00.000Z', resumo: 'Caixa aberto — troco R$ 30,00' }) },
    });
    assert.match(text, /^\[CAIXA\] 🟢 Caixa aberto — Bar &lt;X&gt;/);
    assert.match(text, /Às 18:05 · Caixa aberto — troco R\$ 30,00/);
  });

  it('fechamento de caixa', () => {
    const text = formatObservabilityAlertTelegramText({
      ruleName: 'quiver-tap-caixa-movimento-dev',
      alertState: 'active',
      raw: { rows: hit({ acao: 'caixa.fechar', bar: 'Bar Y' }) },
    });
    assert.match(text, /⚪ Caixa fechado — Bar Y/);
  });

  it('evento não manda "recuperado"; batimento nunca vai ao Telegram', () => {
    assert.equal(formatObservabilityAlertTelegramText({ ruleName: 'quiver-tap-acao-5xx-prd', alertState: 'recovered' }), '');
    assert.equal(formatObservabilityAlertTelegramText({ ruleName: 'quiver-tap-monitoramento-ativo-prd', alertState: 'active' }), '');
  });

  it('5xx em ação leva empresa e ação para o Telegram', () => {
    const text = formatObservabilityAlertTelegramText({
      ruleName: 'quiver-tap-acao-5xx-prd',
      alertState: 'active',
      raw: { rows: hit({ bar: 'Bar Z', acao: 'comanda.fechar', vezes: '4', pessoas: '1' }) },
    });
    assert.match(text, /Bar Z/);
    assert.match(text, /comanda\.fechar/);
  });

  it('CPU alta mostra o percentual', () => {
    const text = formatObservabilityAlertTelegramText({ ruleName: 'quiver-tap-cpu-alta-prd', alertState: 'active', raw: { rows: hit({ uso_pct: '91' }) } });
    assert.match(text, /Uso médio da CPU: 91%/);
  });
});

describe('resumo diário', () => {
  it('sai às 9h de Brasília, uma vez por dia', () => {
    assert.equal(digestDue(new Date('2026-12-04T11:59:00Z'), empty), false); // 08:59
    assert.equal(digestDue(new Date('2026-12-04T12:00:00Z'), empty), true); // 09:00
    assert.equal(digestDue(new Date('2026-12-04T15:00:00Z'), { ...empty, lastDigestDate: '2026-12-04' }), false);
    assert.equal(digestDue(new Date('2026-12-04T12:03:00Z'), { ...empty, lastDigestAttemptAt: '2026-12-04T12:00:00Z' }), false);
  });

  it('batimento parado depois de 3h', () => {
    const state = { ...empty, lastHeartbeatAt: '2026-12-04T08:00:00Z' };
    assert.equal(heartbeatStale(new Date('2026-12-04T10:59:00Z'), state), false);
    assert.equal(heartbeatStale(new Date('2026-12-04T11:01:00Z'), state), true);
    assert.equal(heartbeatStale(new Date(), empty), false);
  });

  it('monta números por bar, alertas e recusas', () => {
    const rows = [
      hit({ acao: 'caixa.abrir', bar: 'Bar A', acoes: '10', recusadas: '2', erros_servidor: '0' }),
      hit({ acao: 'comanda.fechar', bar: 'Bar A', acoes: '30', recusadas: '0', erros_servidor: '1' }),
      hit({ acao: null, bar: null, acoes: '0', recusadas: '0', erros_servidor: '0' }),
    ].join(',');
    const text = buildDailyDigest({
      now: new Date('2026-12-04T12:00:00Z'),
      state: { ...empty, lastHeartbeatAt: '2026-12-04T11:30:00Z', lastHeartbeatEnv: 'prd', lastHeartbeatRows: rows },
      alertCounts: [{ ruleName: 'quiver-tap-acao-5xx-prd', count: 2 }, { ruleName: 'quiver-tap-monitoramento-ativo-prd', count: 24 }],
      pendingRetries: 0,
    });
    assert.match(text, /Ambiente: Produção/);
    assert.match(text, /40 ações · 2 recusadas · 1 erros no servidor/);
    assert.match(text, /• Bar A: 40 ações/);
    assert.match(text, /2 alerta\(s\):/);
    assert.doesNotMatch(text, /: 24\b/, 'o batimento não conta como alerta');
  });

  it('conta escritas em vez de leituras e separa avisos de problemas', () => {
    const rows = [
      hit({ acao: 'comanda.criar', bar: 'Bar A', acoes: '900', escritas: '12', recusadas: '0', erros_servidor: '0' }),
      hit({ acao: 'comandas.consultar', bar: 'Bar A', acoes: '880', escritas: '0', recusadas: '0', erros_servidor: '0' }),
    ].join(',');
    const text = buildDailyDigest({
      now: new Date('2026-12-06T12:00:00Z'),
      state: { ...empty, lastHeartbeatAt: '2026-12-06T11:30:00Z', lastHeartbeatEnv: 'prd', lastHeartbeatRows: rows },
      alertCounts: [
        { ruleName: 'quiver-tap-acao-5xx-prd', count: 1 },
        { ruleName: 'quiver-tap-caixa-movimento-prd', count: 4 },
      ],
      pendingRetries: 0,
    });
    // As leituras automáticas das telas não podem inflar o número de ações do dia.
    assert.match(text, /12 ações \(comandas, vendas, caixa…\)/);
    assert.doesNotMatch(text, /1780 ações|900 ações/);
    assert.match(text, /Problemas/);
    assert.match(text, /1 alerta\(s\):/);
    assert.match(text, /Avisos/);
  });

  it('sem consulta de alertas e sem batimento avisa em vez de inventar', () => {
    const text = buildDailyDigest({ now: new Date(), state: empty, alertCounts: undefined, pendingRetries: 1 });
    assert.match(text, /Nenhum batimento do Kibana/);
    assert.match(text, /Não foi possível consultar os alertas/);
    assert.match(text, /1 alerta\(s\) aguardando/);
  });

  it('reconhece a regra de batimento', () => {
    assert.equal(isHeartbeatRule('quiver-tap-monitoramento-ativo-dev'), true);
    assert.equal(isHeartbeatRule('quiver-tap-cpu-alta-prd'), false);
  });
});

describe('poller com o batimento', () => {
  it('guarda o batimento sem mandar ao Telegram e envia o resumo das 9h', async () => {
    const stateFile = path.join(os.tmpdir(), `alert-digest-test-${process.pid}-${Date.now()}.json`);
    const saved = { file: process.env.KIBANA_ALERT_POLL_STATE_FILE, url: process.env.KIBANA_ALERT_ES_URL };
    const originalFetch = globalThis.fetch;
    process.env.KIBANA_ALERT_POLL_STATE_FILE = stateFile;
    process.env.KIBANA_ALERT_ES_URL = 'http://poller-test.invalid';
    const sent: string[] = [];
    const notified: unknown[] = [];
    try {
      globalThis.fetch = async (input) => {
        if (String(input).includes('/_update/')) return new Response('{}', { status: 200 });
        return new Response(JSON.stringify({ hits: { hits: [{
          _id: 'hb-1',
          _source: { '@timestamp': '2026-12-04T11:50:00.000Z', ruleName: 'quiver-tap-monitoramento-ativo-prd', environment: 'prd', alertState: 'active', rows: hit({ acao: 'caixa.abrir', bar: 'Bar A', acoes: '3', recusadas: '0', erros_servidor: '0' }) },
        }] } }), { status: 200 });
      };
      await pollOnce({ warn() {}, info() {} }, {
        now: () => new Date('2026-12-04T12:01:00Z'),
        notify: async (body) => { notified.push(body); return { sent: true }; },
        sendText: async (text) => { sent.push(text); },
        fetchAlertCounts: async () => [],
      });
      assert.equal(notified.length, 0, 'batimento não vai para o notify');
      const state = loadAlertPollerState();
      assert.equal(state.lastHeartbeatAt, '2026-12-04T11:50:00.000Z');
      assert.equal(state.lastDigestDate, '2026-12-04');
      assert.equal(sent.length, 1);
      assert.match(sent[0]!, /Resumo das últimas 24h/);
      assert.match(sent[0]!, /Bar A: 3 ações/);
    } finally {
      globalThis.fetch = originalFetch;
      if (saved.file === undefined) delete process.env.KIBANA_ALERT_POLL_STATE_FILE; else process.env.KIBANA_ALERT_POLL_STATE_FILE = saved.file;
      if (saved.url === undefined) delete process.env.KIBANA_ALERT_ES_URL; else process.env.KIBANA_ALERT_ES_URL = saved.url;
      fs.rmSync(stateFile, { force: true });
    }
  });
});
