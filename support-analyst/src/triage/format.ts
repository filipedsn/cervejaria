import { sanitizeFreeText } from '../privacy/sanitize.js';
import type { TriageResult } from './types.js';

export function formatTriageMarkdown(result: TriageResult): string {
  const parsed = result.case.parsed;
  const ev = result.case.evidence;
  const lines = [
    `# Triagem de alerta`,
    ``,
    `- Veredito: **${result.verdict}**`,
    `- Confiança: ${result.confidence}`,
    `- Família: ${result.ruleFamily}`,
    `- Gerado em: ${result.generatedAt}`,
    ``,
    `## Entrada`,
    `- Canal: ${parsed.channel}`,
    `- Regra: ${sanitizeFreeText(parsed.ruleName ?? parsed.detectorId ?? '(ausente)', 200)}`,
    `- Estado: ${sanitizeFreeText(parsed.state ?? (parsed.recovered ? 'recuperado' : 'desconhecido'), 120)}`,
    `- Ambiente: ${parsed.environment ?? '(ausente)'}`,
    `- Empresa: ${sanitizeFreeText(parsed.empresa ?? '(ausente)', 120)}`,
    `- Horário (msg): ${sanitizeFreeText(parsed.horarioBr ?? '(ausente)', 80)}`,
    `- Foco ES: ${result.case.focusTimestamp ?? '(ausente)'}`,
    ``,
    `## Evidência`,
    `- Janela: ±${ev.windowMinutes} min`,
    `- Disparos mesma regra: ${ev.sameRuleFires}`,
    `- Recovers mesma regra: ${ev.sameRuleRecovers}`,
    `- Minutos até recover: ${ev.minutesToRecover ?? 'n/d'}`,
    `- Technical ERROR: ${ev.technicalErrorCount}`,
    `- Audit failure: ${ev.auditFailureCount}`,
    `- HTTP 5xx: ${ev.status5xxCount}`,
    `- Nearby api-ready-down: ${ev.nearbyApiReadyDown}`,
    `- Nearby public-ready-down: ${ev.nearbyPublicReadyDown}`,
    `- Nearby postgres: ${ev.nearbyPostgresDown}`,
    `- Nearby es-cluster: ${ev.nearbyEsNotGreen}`,
    `- Alertas na história carregada: ${result.case.history.length}`,
    ``,
    `## Razões`,
    ...result.reasons.map((reason) => `- ${sanitizeFreeText(reason, 400)}`),
    ``,
    `## Próximos checks`,
    ...result.nextChecks.map((check) => `- ${sanitizeFreeText(check, 400)}`),
    ``,
    `> Shadow only: sem escrita no Elastic, sem resposta no Telegram, sem remediação.`,
  ];
  return lines.join('\n');
}

export function formatTriageSummaryLine(result: TriageResult): string {
  const rule = result.case.parsed.ruleName ?? result.case.parsed.detectorId ?? 'sem-regra';
  return `${result.verdict} (${result.confidence}) — ${rule} [${result.ruleFamily}]`;
}
