import type { ParsedTelegramAlert, RuleFamily, TriageCase, TriageResult, TriageVerdict } from './types.js';

const FAST_RECOVER_MINUTES = 10;

function ruleKey(parsed: ParsedTelegramAlert): string {
  return (parsed.ruleName ?? parsed.detectorId ?? '').toLowerCase();
}

export function classifyRuleFamily(parsed: ParsedTelegramAlert): RuleFamily {
  if (parsed.channel === 'CAIXA') return 'cash';
  if (parsed.channel === 'MONITOR_EXTERNO') return 'external_monitor';
  if (parsed.channel === 'ANALISTA') {
    const id = ruleKey(parsed);
    if (id.includes('public-site') || id.includes('public-ready')) return 'availability_public';
    if (id.includes('api-ready') || id.includes('api-down')) return 'availability_api';
    return 'analyst_detector';
  }
  const key = ruleKey(parsed);
  if (!key) return 'unknown';
  if (key.includes('public-ready-down') || key.includes('public-site')) return 'availability_public';
  if (key.includes('api-ready-down')) return 'availability_api';
  if (
    key.includes('postgres') ||
    key.includes('es-cluster') ||
    key.includes('disk-high') ||
    key.includes('container-restart') ||
    key.includes('backup') ||
    key.includes('ssh-')
  ) {
    return 'infra_strong';
  }
  if (key.includes('5xx') || key.includes('nginx-5xx')) return 'http_5xx';
  if (key.includes('ui-error')) return 'frontend_noise';
  if (key.includes('401-surge') || key.includes('auth')) return 'auth_surge';
  if (key.includes('ui-negocio') || key.includes('transacao') || parsed.channel === 'NEGOCIO') return 'business';
  if (key.includes('telemetry') || key.includes('eventloop') || key.includes('latency')) return 'frontend_noise';
  return 'unknown';
}

function pushUnique(list: string[], value: string): void {
  if (!list.includes(value)) list.push(value);
}

/**
 * Deterministic triage. LLM must never override this verdict.
 * Returns INCONCLUSIVO when evidence is thin or conflicting.
 */
export function evaluateTriage(input: TriageCase, generatedAt = new Date().toISOString()): TriageResult {
  const family = classifyRuleFamily(input.parsed);
  const reasons: string[] = [];
  const nextChecks: string[] = [];
  const ev = input.evidence;

  if (input.parsed.channel === 'CAIXA') {
    return {
      verdict: 'REAL',
      confidence: 'high',
      reasons: ['Aviso de caixa é informativo operacional, não é falso positivo de infra.'],
      nextChecks: ['Confirmar se a abertura/fechamento era esperado para a empresa.'],
      ruleFamily: family,
      case: input,
      generatedAt,
    };
  }

  const hasStrongAppFailure =
    ev.status5xxCount > 0 ||
    ev.technicalErrorCount >= 3 ||
    ev.nearbyApiReadyDown ||
    ev.nearbyPostgresDown ||
    ev.nearbyEsNotGreen;

  const networkish = family === 'availability_public' || family === 'external_monitor';
  const strongInfra = family === 'infra_strong' || family === 'availability_api' || family === 'http_5xx';

  let verdict: TriageVerdict = 'INCONCLUSIVO';
  let confidence: TriageResult['confidence'] = 'low';

  if (networkish && !hasStrongAppFailure && !ev.nearbyApiReadyDown) {
    verdict = 'REDE_CLIENTE';
    confidence = ev.nearbyPublicReadyDown || family === 'external_monitor' ? 'medium' : 'low';
    reasons.push('Alerta de disponibilidade pública/monitor externo sem 5xx, API down, Postgres ou ES correlatos.');
    pushUnique(nextChecks, 'Pedir ao cliente um teste em outra rede (4G) e capturar horário exato.');
    pushUnique(nextChecks, 'Confirmar https://tap.quivercloud.com.br/api/ready no mesmo instante.');
  } else if (
    input.parsed.recovered &&
    typeof ev.minutesToRecover === 'number' &&
    ev.minutesToRecover <= FAST_RECOVER_MINUTES &&
    ev.sameRuleFires <= 2 &&
    !hasStrongAppFailure &&
    family !== 'infra_strong'
  ) {
    verdict = 'FALSO_POSITIVO';
    confidence = 'medium';
    reasons.push(`Recuperou em ${ev.minutesToRecover} min com poucos disparos e sem falha forte correlata.`);
    pushUnique(nextChecks, 'Se repetir na mesma empresa, investigar jornada por correlationId.');
  } else if (strongInfra && (hasStrongAppFailure || !input.parsed.recovered || family === 'infra_strong')) {
    verdict = 'REAL';
    confidence = hasStrongAppFailure || family === 'infra_strong' ? 'high' : 'medium';
    reasons.push('Regra de infra/API/5xx com evidência correlata ou estado ativo.');
    if (ev.status5xxCount > 0) reasons.push(`Contagem aproximada de 5xx na janela: ${ev.status5xxCount}.`);
    if (ev.technicalErrorCount > 0) reasons.push(`Logs técnicos ERROR na janela: ${ev.technicalErrorCount}.`);
    pushUnique(nextChecks, 'Abrir o link Kibana do alerta e a jornada do correlationId mais recente, se houver.');
  } else if (family === 'business' && !input.parsed.recovered) {
    verdict = 'REAL';
    confidence = 'medium';
    reasons.push('Aviso de negócio/operação: tratar como evento real até evidência contrária.');
    pushUnique(nextChecks, 'Validar com a empresa se a operação falhou na UI.');
  } else if (family === 'frontend_noise' && ev.technicalErrorCount === 0 && ev.status5xxCount === 0) {
    if (input.parsed.recovered || ev.sameRuleFires <= 1) {
      verdict = 'FALSO_POSITIVO';
      confidence = 'low';
      reasons.push('Ruído de UI/telemetria sem 5xx/ERROR técnico correlato.');
    } else {
      verdict = 'INCONCLUSIVO';
      confidence = 'low';
      reasons.push('Vários disparos de UI sem evidência de API; pode ser cliente ou bug real.');
      pushUnique(nextChecks, 'Checar logs-audit da empresa no horário do alerta.');
    }
  } else if (hasStrongAppFailure) {
    verdict = 'REAL';
    confidence = 'medium';
    reasons.push('Há sinais correlatos de falha de aplicação mesmo com regra ambígua.');
  } else {
    verdict = 'INCONCLUSIVO';
    confidence = 'low';
    reasons.push('Evidência insuficiente ou conflitante para classificar com confiança.');
    pushUnique(nextChecks, 'Reexecutar com --last e comparar regras na mesma janela.');
    pushUnique(nextChecks, 'Se houver correlationId no alerta do Analyst, rodar npm run journey.');
  }

  if (ev.sameRuleFires >= 5 && verdict === 'FALSO_POSITIVO') {
    verdict = 'INCONCLUSIVO';
    confidence = 'low';
    reasons.push('Muitos disparos da mesma regra — não tratar como FP isolado.');
  }

  if (reasons.length === 0) reasons.push('Sem razões adicionais.');
  if (nextChecks.length === 0) pushUnique(nextChecks, 'Manter observação; não alterar produção sem causa raiz.');

  return { verdict, confidence, reasons, nextChecks, ruleFamily: family, case: input, generatedAt };
}
