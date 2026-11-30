import type { WatchHandoff } from '../handoff/types.js';
import { emptyEvidence, evidenceFromHistory } from '../triage/evidence.js';
import type { AlertHistoryEntry, ParsedTelegramAlert, TriageCase } from '../triage/types.js';

/** Maps a VPS watch handoff into a triage case without requiring Telegram text. */
export function handoffToTriageCase(handoff: WatchHandoff, history: AlertHistoryEntry[] = []): TriageCase {
  const recovered = handoff.kind === 'RESOLVED';
  const parsed: ParsedTelegramAlert = {
    channel: 'ANALISTA',
    ruleName: handoff.detectorId,
    detectorId: handoff.detectorId,
    state: recovered ? 'resolved' : handoff.severity,
    recovered,
    environment: handoff.environment,
    headline: `[ANALISTA] ${handoff.severity} — ${handoff.title}`,
    rawText: [
      `[ANALISTA] ${handoff.severity} — ${handoff.title}`,
      `Detector: ${handoff.detectorId}`,
      `Estado: ${recovered ? 'resolved' : 'active'}`,
      `Ambiente: ${handoff.environment}`,
      `Detalhe: ${handoff.detail}`,
    ].join('\n'),
  };
  const syntheticHistory: AlertHistoryEntry[] =
    history.length > 0
      ? history
      : [
          {
            timestamp: handoff.eventAt,
            ruleName: handoff.detectorId,
            alertState: recovered ? 'recovered' : 'active',
            reason: handoff.detail,
            environment: handoff.environment,
          },
        ];
  // Conservador: só sinaliza rede pública a partir do detector. Contagens técnicas
  // reais vêm do Elastic no worker; inventar 5xx aqui gerava REAL falso (feedback VERDICT_WRONG).
  const extras =
    handoff.detectorId === 'public-site-down' && !recovered
      ? { ...emptyEvidence(), nearbyPublicReadyDown: true }
      : emptyEvidence();
  return {
    parsed,
    history: syntheticHistory,
    evidence: evidenceFromHistory(syntheticHistory, parsed, extras),
    focusTimestamp: handoff.eventAt,
  };
}
