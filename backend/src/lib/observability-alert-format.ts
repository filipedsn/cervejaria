import type { KibanaAlertPayload } from './kibana-alert-email.js';
import type { AlertEnrichedContext } from './observability-alert-enrich.js';
import { buildInfraTechnicalDetails, isNegocioAlertRule } from './observability-alert-enrich.js';
import {
  buildObservabilityAlertSections,
  isOperationalAlertRule,
  resolveAlertCopy,
  formatAlertStateLabel,
  resolveEnvironmentLabel,
  isDocumentCountReason,
} from './observability-alert-copy.js';
import { formatCaixaMovimento, parseAlertRows, ruleBaseName, rowDetailLines } from './observability-alert-rows.js';

const TELEGRAM_MAX_CHARS = 4000;
const MISSING = 'Não identificado';
const TELEGRAM_ALLOWED_TAGS = ['b', 'i', 'code', 'pre', 'a'];

/** Cuts Telegram HTML without leaving a partial tag/entity and closes open tags. */
export function truncateTelegramHtml(text: string, max = TELEGRAM_MAX_CHARS): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 40).replace(/<[^>]*$/, '').replace(/&[a-zA-Z0-9#]*$/, '');
  const open: string[] = [];
  for (const match of cut.matchAll(/<(\/?)([a-z]+)(?:\s[^>]*)?>/gi)) {
    const tag = (match[2] ?? '').toLowerCase();
    if (!TELEGRAM_ALLOWED_TAGS.includes(tag)) continue;
    if (match[1]) {
      const index = open.lastIndexOf(tag);
      if (index >= 0) open.splice(index, 1);
    } else {
      open.push(tag);
    }
  }
  return `${cut}…${open.reverse().map((tag) => `</${tag}>`).join('')}`;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function pickContext(payload: KibanaAlertPayload): AlertEnrichedContext {
  return payload.context ?? {};
}

function fieldOrMissing(value?: string): string {
  return value?.trim() ? value.trim() : MISSING;
}

function formatTechnicalBlock(lines: string[]): string {
  if (lines.length === 0) return MISSING;
  return lines.join('\n');
}

function appendTechnicalSection(lines: string[], title: string, details: string[]): void {
  if (details.length === 0) return;
  lines.push('', `<b>${title}:</b>`, escapeHtml(formatTechnicalBlock(details)));
}

/** Linhas técnicas que já aparecem no cabeçalho (regra, estado, horário) não se repetem no corpo. */
const REPEATED_HEADER_LINE = /^(Regra|Estado|Hor[aá]rio do alerta|Motivo do alerta):/i;

function operationalEmoji(severity: ReturnType<typeof resolveAlertCopy>['severity'], isRecovered: boolean): string {
  if (isRecovered) return '✅';
  if (severity === 'critical') return '🚨';
  if (severity === 'high') return '⚠️';
  return 'ℹ️';
}

function formatOperationalTelegram(payload: KibanaAlertPayload): string {
  const ctx = pickContext(payload);
  const state = formatAlertStateLabel(payload.alertState);
  const copy = resolveAlertCopy(payload.ruleName);
  const env = resolveEnvironmentLabel(payload.ruleName);
  const sections = buildObservabilityAlertSections(payload);
  const negocio = isNegocioAlertRule(payload.ruleName);

  // Business notices: firing only — skip recover to avoid chat noise (TAP-188).
  if (negocio && state.isRecovered) return '';

  const emoji = operationalEmoji(copy.severity, state.isRecovered);
  const headline = state.isRecovered
    ? `${emoji} RECUPERADO — ${escapeHtml(ctx.operacao ?? copy.title)}`
    : negocio
      ? `${emoji} AVISO DE OPERAÇÃO`
      : `${emoji} ERRO NA OPERAÇÃO`;

  const cenario = fieldOrMissing(ctx.cenario ?? ctx.errorDescription ?? payload.reason);
  const lines: string[] = [headline, ''];

  if (!state.isRecovered) {
    lines.push(
      `<b>Empresa:</b> ${escapeHtml(fieldOrMissing(ctx.empresa))}`,
      `<b>Funcionalidade:</b> ${escapeHtml(fieldOrMissing(ctx.operacao))}`,
      `<b>Usuário:</b> ${escapeHtml(fieldOrMissing(ctx.usuario))}`,
      `<b>Cenário:</b> ${escapeHtml(cenario)}`,
    );
    appendTechnicalSection(
      lines,
      'Detalhamento',
      (ctx.technicalDetails ?? buildInfraTechnicalDetails(payload)).filter((line) => !REPEATED_HEADER_LINE.test(line)),
    );
  } else {
    lines.push(
      `<b>Empresa:</b> ${escapeHtml(fieldOrMissing(ctx.empresa))}`,
      `<b>Funcionalidade:</b> ${escapeHtml(fieldOrMissing(ctx.operacao))}`,
      `<b>Cenário:</b> ${escapeHtml(cenario)}`,
      `<b>Detalhamento:</b> ${escapeHtml(
        cenario !== MISSING
          ? `${cenario} — voltou ao normal. Confira se a operação concluiu corretamente no app.`
          : 'O monitoramento indica que a condição normalizou. Confira se a operação concluiu corretamente no app.',
      )}`,
    );
  }

  const raw = payload.raw && typeof payload.raw === 'object' ? (payload.raw as Record<string, unknown>) : {};
  const duracao = state.isRecovered ? formatDuration(payload.activeSince, raw['@timestamp']) : undefined;
  lines.push('', escapeHtml([sections.timestampBr, env, duracao].filter(Boolean).join(' · ')));

  if (sections.viewInAppUrl) {
    lines.push('', `<a href="${escapeHtml(sections.viewInAppUrl)}">Abrir no Kibana</a>`);
  }

  return lines.join('\n');
}

/** "durou cerca de 4 min" a partir do início guardado pelo poller. */
export function formatDuration(activeSince?: string, endedAt?: unknown): string | undefined {
  if (!activeSince) return undefined;
  const start = Date.parse(activeSince);
  const end = typeof endedAt === 'string' || typeof endedAt === 'number' ? new Date(endedAt).getTime() : Date.now();
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return undefined;
  const min = Math.max(1, Math.round((end - start) / 60_000));
  if (min < 60) return `durou cerca de ${min} min`;
  const h = Math.floor(min / 60);
  const rest = min % 60;
  return `durou cerca de ${h} h${rest ? ` ${rest} min` : ''}`;
}

/** Linhas técnicas que já aparecem no cabeçalho (regra, estado, horário) não se repetem no corpo. */

function formatInfraTelegram(payload: KibanaAlertPayload): string {
  const sections = buildObservabilityAlertSections(payload);
  const copy = resolveAlertCopy(payload.ruleName);
  const state = formatAlertStateLabel(payload.alertState);
  const raw = payload.raw && typeof payload.raw === 'object' ? (payload.raw as Record<string, unknown>) : {};
  const when = [sections.timestampBr, sections.environment].filter(Boolean).join(' · ');

  if (state.isRecovered) {
    const duracao = formatDuration(payload.activeSince, raw['@timestamp']);
    const lines = [
      `<b>✅ Normalizado — ${escapeHtml(copy.title)}</b>`,
      escapeHtml([when, duracao].filter(Boolean).join(' · ')),
    ];
    if (sections.viewInAppUrl) lines.push(`<a href="${escapeHtml(sections.viewInAppUrl)}">Abrir no Kibana</a>`);
    return lines.join('\n');
  }

  const emoji = copy.severity === 'critical' ? '🚨' : copy.severity === 'info' ? 'ℹ️' : '⚠️';
  // TAP-209: o que a regra encontrou (bar, ação, contagens), vindo das linhas do ES|QL.
  const rowLines = rowDetailLines(payload.ruleName, parseAlertRows(payload.raw));
  const extra = buildInfraTechnicalDetails(payload).filter(
    (line) => !isDocumentCountReason(line) && !REPEATED_HEADER_LINE.test(line) && !rowLines.includes(line),
  );

  const lines: string[] = [`<b>${emoji} ${escapeHtml(copy.title)}</b>`, escapeHtml(when), '', `<b>O que aconteceu:</b> ${escapeHtml(copy.summary)}`];
  if (rowLines.length > 0) lines.push(escapeHtml(rowLines.join('\n')));
  lines.push('', `<b>Impacto:</b> ${escapeHtml(sections.impact)}`);
  if (sections.actions.length > 0) {
    lines.push('<b>O que fazer:</b>');
    sections.actions.forEach((action, index) => lines.push(`${index + 1}. ${escapeHtml(action)}`));
  }
  if (sections.technicalReason && !isDocumentCountReason(sections.technicalReason)) {
    lines.push(`<i>Motivo técnico: ${escapeHtml(sections.technicalReason)}</i>`);
  }
  if (extra.length > 0) lines.push(escapeHtml(extra.join('\n')));
  if (sections.viewInAppUrl) lines.push('', `<a href="${escapeHtml(sections.viewInAppUrl)}">Abrir no Kibana</a>`);
  return lines.join('\n');
}

const SECURITY_RULES = ['login-recusado', 'ssh-bruteforce', 'ssh-login', '401-surge'];

/** Prefixo pelo tipo do alerta: quem lê sabe do que se trata sem abrir a mensagem. */
export function telegramPrefix(ruleName?: string): string {
  const base = ruleBaseName(ruleName);
  const copy = resolveAlertCopy(ruleName);
  if (base.startsWith('caixa-')) return '[CAIXA]';
  if (SECURITY_RULES.some((key) => base.includes(key))) return '[SEGURANÇA]';
  if (isNegocioAlertRule(ruleName)) return '[NEGÓCIO]';
  if (copy.category === 'business') return '[OPERAÇÃO]';
  if (copy.category === 'app') return '[APLICAÇÃO]';
  return '[SAÚDE]';
}

export function formatObservabilityAlertTelegramText(payload: KibanaAlertPayload): string {
  const copy = resolveAlertCopy(payload.ruleName);
  const state = formatAlertStateLabel(payload.alertState);
  // Batimento vira resumo diário no poller; evento pontual não tem "recuperado".
  if (copy.kind === 'heartbeat') return '';
  if (copy.kind === 'event' && state.isRecovered) return '';
  if (ruleBaseName(payload.ruleName) === 'caixa-movimento') {
    const aviso = formatCaixaMovimento(parseAlertRows(payload.raw), resolveEnvironmentLabel(payload.ruleName));
    return aviso ? truncateTelegramHtml(`[CAIXA] ${escapeHtml(aviso)}`) : '';
  }
  const body = isOperationalAlertRule(payload.ruleName)
    ? formatOperationalTelegram(payload)
    : formatInfraTelegram(payload);
  if (!body.trim()) return '';
  return truncateTelegramHtml(`${telegramPrefix(payload.ruleName)} ${body}`);
}

function formatOperationalEmailHtml(payload: KibanaAlertPayload): string {
  const ctx = pickContext(payload);
  const state = formatAlertStateLabel(payload.alertState);
  const copy = resolveAlertCopy(payload.ruleName);
  const env = resolveEnvironmentLabel(payload.ruleName);
  const sections = buildObservabilityAlertSections(payload);
  const headline = state.isRecovered
    ? `Recuperado — ${ctx.operacao ?? copy.title}`
    : `Erro na operação — ${ctx.operacao ?? copy.title}`;

  const cenario = fieldOrMissing(ctx.cenario ?? ctx.errorDescription ?? payload.reason);
  const recoveredDetail =
    cenario !== MISSING
      ? `${cenario} — voltou ao normal. Confira se a operação concluiu corretamente no app.`
      : 'O monitoramento indica que a condição normalizou. Confira se a operação concluiu corretamente no app.';

  const bodyRows = state.isRecovered
    ? `
      <p><strong>Empresa:</strong> ${escapeHtml(fieldOrMissing(ctx.empresa))}<br>
      <strong>Funcionalidade:</strong> ${escapeHtml(fieldOrMissing(ctx.operacao))}</p>
      <p><strong>Cenario:</strong> ${escapeHtml(cenario)}</p>
      <p><strong>Detalhamento:</strong> ${escapeHtml(recoveredDetail)}</p>
    `
    : `
      <p><strong>Empresa:</strong> ${escapeHtml(fieldOrMissing(ctx.empresa))}<br>
      <strong>Funcionalidade:</strong> ${escapeHtml(fieldOrMissing(ctx.operacao))}<br>
      <strong>Usuario:</strong> ${escapeHtml(fieldOrMissing(ctx.usuario))}</p>
      <p><strong>Cenario:</strong> ${escapeHtml(
        fieldOrMissing(ctx.cenario ?? ctx.errorDescription ?? payload.reason),
      )}</p>
      ${
        (ctx.technicalDetails?.length ?? 0) > 0
          ? `<h3 style="margin-bottom: 0.25rem;">Detalhamento</h3><pre style="white-space: pre-wrap; font-size: 13px; background: #f6f6f6; padding: 12px; border-radius: 6px;">${escapeHtml(
              formatTechnicalBlock(ctx.technicalDetails ?? []),
            )}</pre>`
          : ''
      }
    `;

  return `
    <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto; line-height: 1.5;">
      <h2 style="color:#e69500; margin-bottom: 0.25rem;">${escapeHtml(headline)}</h2>
      <p style="margin-top: 0;"><strong>Estado:</strong> ${escapeHtml(state.label)}<br>
      <strong>Ambiente:</strong> ${escapeHtml(env)}${
        sections.timestampBr ? `<br><strong>Horário:</strong> ${escapeHtml(sections.timestampBr)} (Brasília)` : ''
      }</p>
      ${bodyRows}
      ${payload.ruleName ? `<p style="font-size: 13px; color: #555;"><strong>Regra:</strong> <code>${escapeHtml(payload.ruleName)}</code></p>` : ''}
      ${sections.viewInAppUrl ? `<p><a href="${escapeHtml(sections.viewInAppUrl)}" style="color:#e69500;">Abrir no Kibana</a></p>` : ''}
    </div>
  `;
}

function formatInfraEmailHtml(payload: KibanaAlertPayload): string {
  const sections = buildObservabilityAlertSections(payload);
  const copy = resolveAlertCopy(payload.ruleName);
  const state = formatAlertStateLabel(payload.alertState);

  const problema = state.isRecovered ? copy.title : sections.summary;
  const detalhamentoParts: string[] = [];

  if (state.isRecovered) {
    detalhamentoParts.push(sections.summary, sections.impact);
  } else {
    detalhamentoParts.push(sections.impact);
    sections.actions.forEach((action, index) => {
      detalhamentoParts.push(`${index + 1}. ${action}`);
    });
  }

  if (sections.technicalReason && !isDocumentCountReason(sections.technicalReason)) {
    detalhamentoParts.push(`Motivo técnico: ${sections.technicalReason}`);
  }

  const infraTechnical = buildInfraTechnicalDetails(payload).filter(
    (line) => !isDocumentCountReason(line),
  );
  for (const line of infraTechnical) {
    if (!detalhamentoParts.some((part) => part.includes(line))) {
      detalhamentoParts.push(line);
    }
  }

  return `
    <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto; line-height: 1.5;">
      <h2 style="color:#e69500; margin-bottom: 0.25rem;">${escapeHtml(sections.headline)}</h2>
      <p style="margin-top: 0;"><strong>Estado:</strong> ${escapeHtml(sections.stateLabel)}<br>
      <strong>Ambiente:</strong> ${escapeHtml(sections.environment)}${
        sections.timestampBr ? `<br><strong>Horário:</strong> ${escapeHtml(sections.timestampBr)} (Brasília)` : ''
      }</p>

      <h3 style="margin-bottom: 0.25rem;">Problema</h3>
      <p>${escapeHtml(problema)}</p>

      <h3 style="margin-bottom: 0.25rem;">Detalhamento</h3>
      <p style="white-space: pre-line;">${escapeHtml(detalhamentoParts.join('\n'))}</p>

      ${sections.ruleId ? `<p style="font-size: 13px; color: #555;"><strong>Regra:</strong> <code>${escapeHtml(sections.ruleId)}</code></p>` : ''}
      ${sections.viewInAppUrl ? `<p><a href="${escapeHtml(sections.viewInAppUrl)}" style="color:#e69500;">Abrir no Kibana</a></p>` : ''}
    </div>
  `;
}

export function formatObservabilityAlertEmailHtml(payload: KibanaAlertPayload): string {
  return isOperationalAlertRule(payload.ruleName)
    ? formatOperationalEmailHtml(payload)
    : formatInfraEmailHtml(payload);
}

export function formatObservabilityAlertEmailSubject(payload: KibanaAlertPayload): string {
  const env = resolveEnvironmentLabel(payload.ruleName);
  const state = formatAlertStateLabel(payload.alertState);
  const prefix = state.isRecovered ? '[Recuperado]' : '[Alerta]';

  if (isOperationalAlertRule(payload.ruleName)) {
    const ctx = pickContext(payload);
    const operacao = ctx.operacao ?? resolveAlertCopy(payload.ruleName).title;
    const empresa = ctx.empresa ? ` — ${ctx.empresa}` : '';
    return `${prefix} Quiver Tap — ${operacao}${empresa} (${env})`;
  }

  const copy = resolveAlertCopy(payload.ruleName);
  return `${prefix} Quiver Tap — ${copy.title} (${env})`;
}
