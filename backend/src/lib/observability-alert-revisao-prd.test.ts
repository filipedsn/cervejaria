// Revisão de PRD 06/12/2026 (TAP-209): o que mudou nas mensagens do Telegram depois do primeiro uso real.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { trackActiveSince, type AlertPollerState } from './alert-poller-state.js';
import { formatDuration, formatObservabilityAlertTelegramText, telegramPrefix } from './observability-alert-format.js';
import { reais, rowDetailLines } from './observability-alert-rows.js';

const empty: AlertPollerState = { processedAlertIds: [] } as unknown as AlertPollerState;

describe('prefixo pelo tipo do alerta', () => {
  it('caixa, segurança, negócio, aplicação e saúde', () => {
    assert.equal(telegramPrefix('quiver-tap-caixa-movimento-prd'), '[CAIXA]');
    assert.equal(telegramPrefix('quiver-tap-caixa-divergencia-prd'), '[CAIXA]');
    assert.equal(telegramPrefix('quiver-tap-login-recusado-prd'), '[SEGURANÇA]');
    assert.equal(telegramPrefix('quiver-tap-ssh-bruteforce-prd'), '[SEGURANÇA]');
    assert.equal(telegramPrefix('quiver-tap-ui-negocio-prd'), '[NEGÓCIO]');
    assert.equal(telegramPrefix('quiver-tap-api-ready-down-prd'), '[SAÚDE]');
  });
});

describe('valores em reais', () => {
  it('usa separador de milhar e espaço comum depois do R$', () => {
    assert.equal(reais(2367), 'R$ 2.367,00');
    assert.equal(reais('30.5'), 'R$ 30,50');
    assert.equal(reais(undefined), undefined);
  });
});

describe('caixa fechado com diferença ou sem contagem', () => {
  it('sem contagem diz que não houve conferência e mostra o esperado', () => {
    const lines = rowDetailLines('quiver-tap-caixa-divergencia-prd', [
      { bar: 'Bar A', diferenca: 2367, esperado: 2367, contado: 0, sem_contagem: 1, fechado_em: '2026-12-06T03:10:00.000Z' },
    ]);
    const text = lines.join('\n');
    assert.match(text, /SEM CONTAGEM/);
    assert.match(text, /Esperado no caixa: R\$ 2\.367,00/);
    assert.doesNotMatch(text, /Diferença:/);
  });

  it('com contagem mostra diferença, esperado e contado', () => {
    const text = rowDetailLines('quiver-tap-caixa-divergencia-prd', [
      { bar: 'Bar A', diferenca: 80, esperado: 1200, contado: 1120, sem_contagem: 0 },
    ]).join('\n');
    assert.match(text, /Diferença: R\$ 80,00/);
    assert.match(text, /Esperado: R\$ 1\.200,00/);
    assert.match(text, /Contado: R\$ 1\.120,00/);
    assert.doesNotMatch(text, /SEM CONTAGEM/);
  });
});

describe('duração do alerta no "Normalizado"', () => {
  it('formata minutos e horas', () => {
    assert.equal(formatDuration('2026-12-06T10:00:00.000Z', '2026-12-06T10:04:10.000Z'), 'durou cerca de 4 min');
    assert.equal(formatDuration('2026-12-06T10:00:00.000Z', '2026-12-06T11:30:00.000Z'), 'durou cerca de 1 h 30 min');
    assert.equal(formatDuration(undefined, '2026-12-06T10:04:10.000Z'), undefined);
    assert.equal(formatDuration('2026-12-06T10:05:00.000Z', '2026-12-06T10:00:00.000Z'), undefined);
  });

  it('o poller guarda o início no ativo e devolve no recuperado', () => {
    const src = { ruleName: 'quiver-tap-api-ready-down-prd', alertId: 'a1', alertState: 'active' };
    const first = trackActiveSince(empty, src, '2026-12-06T10:00:00.000Z');
    assert.equal(first.activeSince, undefined);
    // Repetição do ativo não reinicia a contagem.
    const again = trackActiveSince(first.state, src, '2026-12-06T10:02:00.000Z');
    const done = trackActiveSince(again.state, { ...src, alertState: 'recovered' }, '2026-12-06T10:04:00.000Z');
    assert.equal(done.activeSince, '2026-12-06T10:00:00.000Z');
    assert.deepEqual(done.state.activeSince, {});
  });
});

describe('mensagem operacional sem linhas repetidas', () => {
  it('regra e estado não saem duas vezes', () => {
    const text = formatObservabilityAlertTelegramText({
      ruleName: 'quiver-tap-acao-5xx-prd',
      alertState: 'active',
      reason: 'Regra: quiver-tap-acao-5xx-prd\nEstado: active',
    });
    assert.ok((text.match(/Regra:/g) ?? []).length <= 1, text);
    assert.ok((text.match(/Estado:/g) ?? []).length <= 1, text);
  });
});

describe('bar parado', () => {
  it('diz quando a equipe agiu pela última vez e o movimento da mesma noite da semana passada', () => {
    const text = rowDetailLines('quiver-tap-bar-parado-prd', [
      { bar: 'Bar A', acoes_semana_passada: 256, ultimo: '2026-12-11T22:29:58.936Z' },
    ]).join('\n');
    assert.match(text, /Empresa: Bar A/);
    assert.match(text, /Última ação da equipe: .*19:29/);
    assert.match(text, /Ações na mesma noite da semana passada: 256/);
  });
});
