import assert from 'node:assert/strict';
import test from 'node:test';
import {
  HISTORICO_SEM_REDIRECIONAMENTO,
  dashboardHistoricoTarget,
  historicoRedirectTarget,
} from '../src/lib/historico-redirects';

test('TAP-218: /dashboard abre o quadro canônico levando o mês escolhido', () => {
  assert.equal(historicoRedirectTarget('/dashboard', '?modo=mes&ano=2026&mes=8'), '/operacao/dashboard?modo=mes&ano=2026&mes=8');
  assert.equal(historicoRedirectTarget('/dashboard/', ''), '/operacao/dashboard');
});

test('TAP-218: /dashboard leva o período e descarta filtros que só existiam no modelo por evento', () => {
  assert.equal(
    dashboardHistoricoTarget('?modo=periodo&de=2026-07-01&ate=2026-07-31&trailerId=pv1&tipo=agendado'),
    '/operacao/dashboard?modo=periodo&de=2026-07-01&ate=2026-07-31',
  );
});

test('TAP-218: ranking por série (página e TV) abre o ranking da agenda de mesmo id', () => {
  assert.equal(historicoRedirectTarget('/ranking/serie/serie1', '?escopo=geral'), '/operacao/ranking/tv?agendaId=serie1&escopo=geral');
  assert.equal(historicoRedirectTarget('/ranking/serie/serie1', ''), '/operacao/ranking/tv?agendaId=serie1&escopo=mensal');
  assert.equal(
    historicoRedirectTarget('/ranking/tv/serie/serie1', '?escopo=mensal&mes=2026-08&eventoId=ev1'),
    '/operacao/ranking/tv?agendaId=serie1&escopo=mensal',
  );
});

test('TAP-218: TV antiga do ranking de um evento abre o ranking da ocorrência de mesmo id', () => {
  assert.equal(historicoRedirectTarget('/ranking/tv/ev1', ''), '/operacao/ranking/tv?ocorrenciaId=ev1&escopo=dia');
  assert.equal(historicoRedirectTarget('/ranking/tv/ev%201', ''), '/operacao/ranking/tv?ocorrenciaId=ev+1&escopo=dia');
});

test('TAP-218: o modo demonstração da TV continua na tela antiga', () => {
  assert.equal(historicoRedirectTarget('/ranking/tv/ev1', '?demo=12'), null);
  assert.equal(historicoRedirectTarget('/ranking/tv/serie/serie1', '?demo=8&escopo=geral'), null);
  assert.equal(historicoRedirectTarget('/ranking/tv/ev1', '?demo=0'), '/operacao/ranking/tv?ocorrenciaId=ev1&escopo=dia');
});

test('TAP-218: telas com lacuna na conciliação não redirecionam', () => {
  assert.deepEqual([...HISTORICO_SEM_REDIRECIONAMENTO], ['/eventos/:eventoId/resumo', '/ranking/periodo/:eventoId', '/ranking/tv/periodo/:eventoId']);
  assert.equal(historicoRedirectTarget('/eventos/ev1/resumo', ''), null);
  assert.equal(historicoRedirectTarget('/ranking/periodo/ev1', '?escopo=geral'), null);
  assert.equal(historicoRedirectTarget('/ranking/tv/periodo/ev1', '?escopo=mensal'), null);
});

test('TAP-218: telas canônicas e de operação não entram no mapa', () => {
  for (const path of ['/operacao/dashboard', '/operacao/ranking/tv', '/eventos', '/comandas', '/ranking', '/']) {
    assert.equal(historicoRedirectTarget(path, ''), null, path);
  }
});

test('TAP-219: a página antiga do ranking de um evento abre o ranking da ocorrência de mesmo id', () => {
  assert.equal(historicoRedirectTarget('/ranking/ev1', ''), '/operacao/ranking/tv?ocorrenciaId=ev1&escopo=dia');
  assert.equal(historicoRedirectTarget('/ranking/ev1', '?escopo=mensal&mes=2026-08'), '/operacao/ranking/tv?ocorrenciaId=ev1&escopo=dia');
  // Os caminhos irmãos seguem as próprias regras.
  assert.equal(historicoRedirectTarget('/ranking/periodo', ''), null);
  assert.equal(historicoRedirectTarget('/ranking/tv', ''), null);
});
