/**
 * TAP-209 — resumo diário "Monitoramento ativo" e aviso de batimento parado.
 *
 * A regra quiver-tap-monitoramento-ativo-<ambiente> roda de hora em hora no Kibana e grava um
 * documento com os números das últimas 24h. O poller guarda o último (alert-poller-state) e:
 * - às 9h (Brasília) manda o resumo no Telegram: se ele não chegar, a cadeia de alertas está quebrada;
 * - se o batimento some por mais de 3h, avisa que o Kibana parou de avaliar as regras.
 */
import type { AlertPollerState } from './alert-poller-state.js';
import { resolveAlertCopy } from './observability-alert-copy.js';
import { actionLabel, horaBr, parseAlertRows } from './observability-alert-rows.js';

export const DIGEST_HOUR_BRT = 9;
export const HEARTBEAT_STALE_MS = 3 * 60 * 60_000;
const DIGEST_RETRY_MS = 5 * 60_000;

export type AlertCount = { ruleName: string; count: number };

export function isHeartbeatRule(ruleName: unknown): boolean {
  return typeof ruleName === 'string' && resolveAlertCopy(ruleName).kind === 'heartbeat';
}

/** Data (AAAA-MM-DD) e hora em America/Sao_Paulo. */
export function brtParts(now: Date): { date: string; hour: number } {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' })
      .formatToParts(now)
      .map((p) => [p.type, p.value]),
  );
  return { date: `${parts.year}-${parts.month}-${parts.day}`, hour: Number(parts.hour) };
}

export function digestDue(now: Date, state: AlertPollerState): boolean {
  const { date, hour } = brtParts(now);
  if (hour < DIGEST_HOUR_BRT || state.lastDigestDate === date) return false;
  const attempt = state.lastDigestAttemptAt ? Date.parse(state.lastDigestAttemptAt) : NaN;
  return !(Number.isFinite(attempt) && now.getTime() - attempt < DIGEST_RETRY_MS);
}

export function heartbeatStale(now: Date, state: AlertPollerState): boolean {
  const last = state.lastHeartbeatAt ? Date.parse(state.lastHeartbeatAt) : NaN;
  return Number.isFinite(last) && now.getTime() - last > HEARTBEAT_STALE_MS;
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

const n = (v: unknown) => {
  const x = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(x) ? x : 0;
};
const fmt = (v: number) => v.toLocaleString('pt-BR');

function envLabel(env?: string): string {
  if (env === 'prd') return 'Produção';
  if (env === 'dev') return 'Desenvolvimento';
  return env ?? 'não identificado';
}

function idade(ms: number): string {
  const min = Math.round(ms / 60_000);
  return min < 120 ? `${min} min` : `${Math.round(min / 60)} h`;
}

export type DigestInput = {
  now: Date;
  state: AlertPollerState;
  /** undefined = não foi possível consultar o índice de alertas. */
  alertCounts?: AlertCount[];
  pendingRetries: number;
};

/** Avisos informativos (não são problema): aparecem separados no resumo. */
function isInformative(ruleName: string): boolean {
  const copy = resolveAlertCopy(ruleName);
  return copy.severity === 'info' || /caixa-movimento/.test(ruleName);
}

export function buildDailyDigest({ now, state, alertCounts, pendingRetries }: DigestInput): string {
  const lines: string[] = [`[RESUMO] ℹ️ <b>Resumo das últimas 24h</b>`, `Ambiente: ${escapeHtml(envLabel(state.lastHeartbeatEnv))}`, ''];

  lines.push('<b>Monitoramento</b>');
  const last = state.lastHeartbeatAt ? Date.parse(state.lastHeartbeatAt) : NaN;
  if (!Number.isFinite(last)) lines.push('⚠️ Nenhum batimento do Kibana registrado ainda: confira a regra monitoramento-ativo.');
  else if (now.getTime() - last > HEARTBEAT_STALE_MS) lines.push(`⚠️ Kibana sem batimento há ${idade(now.getTime() - last)}: as regras podem não estar rodando.`);
  else lines.push(`Kibana avaliando as regras: último batimento às ${horaBr(state.lastHeartbeatAt)} (há ${idade(Math.max(0, now.getTime() - last))}).`);
  lines.push(`Telegram: funcionando (esta mensagem chegou)${pendingRetries ? ` · ${pendingRetries} alerta(s) aguardando nova tentativa` : ''}.`, '');

  if (!alertCounts) lines.push('<b>Problemas</b>', 'Não foi possível consultar os alertas das últimas 24h.', '');
  else {
    const relevant = alertCounts.filter((a) => !isHeartbeatRule(a.ruleName)).sort((a, b) => b.count - a.count);
    const problemas = relevant.filter((a) => !isInformative(a.ruleName));
    const avisos = relevant.filter((a) => isInformative(a.ruleName));
    const total = problemas.reduce((s, a) => s + a.count, 0);
    lines.push('<b>Problemas</b>');
    if (!total) lines.push('Nenhum. ✅');
    else {
      lines.push(`${fmt(total)} alerta(s):`);
      for (const a of problemas.slice(0, 8)) lines.push(`• ${escapeHtml(resolveAlertCopy(a.ruleName).title)}: ${fmt(a.count)}`);
    }
    if (avisos.length) {
      lines.push('', '<b>Avisos</b>');
      for (const a of avisos) lines.push(`• ${escapeHtml(resolveAlertCopy(a.ruleName).title)}: ${fmt(a.count)}`);
    }
    lines.push('');
  }

  const rows = parseAlertRows({ rows: state.lastHeartbeatRows }).filter((r) => n(r.acoes) > 0);
  // escritas: o que o bar fez. Batimento antigo (sem a coluna) cai no total de ações.
  const temEscritas = rows.some((r) => r.escritas !== undefined && r.escritas !== null);
  const feito = (r: Record<string, unknown>) => (temEscritas ? n(r.escritas) : n(r.acoes));
  lines.push('<b>Operação</b>');
  if (!rows.length) lines.push('Nenhuma ação registrada na trilha nas últimas 24h.');
  else {
    const porBar = new Map<string, { feitas: number; recusadas: number; erros: number }>();
    const recusas = new Map<string, number>();
    let consultas = 0;
    for (const r of rows) {
      const bar = typeof r.bar === 'string' && r.bar.trim() ? r.bar.trim() : 'sem empresa (portal/login)';
      const agg = porBar.get(bar) ?? { feitas: 0, recusadas: 0, erros: 0 };
      agg.feitas += feito(r); agg.recusadas += n(r.recusadas); agg.erros += n(r.erros_servidor);
      porBar.set(bar, agg);
      consultas += Math.max(0, n(r.acoes) - feito(r));
      if (n(r.recusadas) > 0) recusas.set(String(r.acao), (recusas.get(String(r.acao)) ?? 0) + n(r.recusadas));
    }
    const tot = [...porBar.values()].reduce((s, a) => ({ feitas: s.feitas + a.feitas, recusadas: s.recusadas + a.recusadas, erros: s.erros + a.erros }), { feitas: 0, recusadas: 0, erros: 0 });
    const nome = temEscritas ? 'ações (comandas, vendas, caixa…)' : 'ações';
    lines.push(`${fmt(tot.feitas)} ${nome} · ${fmt(tot.recusadas)} recusadas · ${fmt(tot.erros)} erros no servidor`);
    for (const [bar, a] of [...porBar.entries()].filter(([, a]) => a.feitas || a.recusadas || a.erros).sort((x, y) => y[1].feitas - x[1].feitas).slice(0, 10)) {
      lines.push(`• ${escapeHtml(bar)}: ${fmt(a.feitas)} ações${a.recusadas ? ` · ${fmt(a.recusadas)} recusadas` : ''}${a.erros ? ` · ${fmt(a.erros)} erros` : ''}`);
    }
    if (temEscritas && consultas) lines.push(`Telas abertas: ${fmt(consultas)} consultas automáticas (não contam como ação).`);
    const top = [...recusas.entries()].sort((x, y) => y[1] - x[1]).slice(0, 5);
    if (top.length) {
      lines.push('', 'Recusas mais comuns:');
      for (const [acao, qtd] of top) lines.push(`• ${escapeHtml(actionLabel(acao))}: ${fmt(qtd)}`);
    }
  }
  return lines.join('\n');
}

export function buildHeartbeatStaleText(now: Date, state: AlertPollerState): string {
  const last = state.lastHeartbeatAt ? Date.parse(state.lastHeartbeatAt) : NaN;
  return [
    '[SAÚDE] 🚨 <b>Kibana parou de avaliar os alertas</b>',
    `Ambiente: ${escapeHtml(envLabel(state.lastHeartbeatEnv))}`,
    '',
    `<b>Problema:</b> o batimento de hora em hora não chega há ${Number.isFinite(last) ? idade(now.getTime() - last) : 'mais de 3 h'}.`,
    'Enquanto isso, nenhum outro alerta (API fora, erros, caixa) vai chegar aqui.',
    '',
    '<b>O que fazer:</b>',
    '1. Confira se o Kibana está de pé (painel Ops ou docker ps no VPS).',
    '2. No Kibana, veja se a regra quiver-tap-monitoramento-ativo está ligada e sem erro.',
  ].join('\n');
}

/** Mandado uma vez quando o Telegram passa a entregar de verdade (sai do modo de teste ou liga pela primeira vez). */
export function buildTelegramLiveText(state: AlertPollerState, releaseSha?: string): string {
  const versao = releaseSha && /^[0-9a-f]{7,40}$/.test(releaseSha) ? releaseSha.slice(0, 8) : undefined;
  return [
    '[SAÚDE] ✅ <b>Alertas no ar — Telegram ligado</b>',
    'A partir de agora os alertas do Kibana chegam aqui.',
    `Ambiente: ${escapeHtml(envLabel(state.lastHeartbeatEnv))}${versao ? ` · versão ${versao}` : ''}`,
    `Resumo diário às ${DIGEST_HOUR_BRT}h (Brasília).`,
  ].join('\n');
}

export function buildHeartbeatBackText(state: AlertPollerState): string {
  return [
    '[SAÚDE] ✅ <b>Normalizado — Kibana voltou a avaliar os alertas</b>',
    `Ambiente: ${escapeHtml(envLabel(state.lastHeartbeatEnv))}`,
    `Batimento recebido às ${horaBr(state.lastHeartbeatAt) ?? '?'}.`,
  ].join('\n');
}
