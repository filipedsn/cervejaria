import type { TriageVerdict } from '../triage/types.js';
import type { DetectorId } from '../watch/types.js';

/** First cut of SELECTIVE_LLM_POLICY: skip clear FP/network/cash; ask LLM only for REAL/INCONCLUSIVO. */
export function shouldUseLlm(options: {
  verdict: TriageVerdict;
  confidence: 'high' | 'medium' | 'low';
  detectorId?: DetectorId | string;
}): boolean {
  const id = (options.detectorId ?? '').toLowerCase();
  if (id.includes('caixa') || id === 'local-network-down') return false;
  if (options.verdict === 'FALSO_POSITIVO' || options.verdict === 'REDE_CLIENTE') return false;
  if (options.verdict !== 'REAL' && options.verdict !== 'INCONCLUSIVO') return false;
  return options.confidence === 'high' || options.confidence === 'medium';
}
