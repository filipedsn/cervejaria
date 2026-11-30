import type { TriageVerdict } from '../triage/types.js';
import type { DetectorId } from '../watch/types.js';
import type { SelectiveLlmPolicy } from './selective-policy.js';

/**
 * SELECTIVE_LLM_POLICY (formal):
 * 1. Nunca para FALSO_POSITIVO / REDE_CLIENTE / caixa / local-network-down
 * 2. Só REAL ou INCONCLUSIVO com confiança medium|high
 * 3. Skip adicional por detector listado na policy gerada do feedback (WRONG recorrente)
 */
export function shouldUseLlm(options: {
  verdict: TriageVerdict;
  confidence: 'high' | 'medium' | 'low';
  detectorId?: DetectorId | string;
  policy?: Pick<SelectiveLlmPolicy, 'skipDetectors'>;
}): boolean {
  const id = (options.detectorId ?? '').toLowerCase();
  if (id.includes('caixa') || id === 'local-network-down') return false;
  if (options.verdict === 'FALSO_POSITIVO' || options.verdict === 'REDE_CLIENTE') return false;
  if (options.verdict !== 'REAL' && options.verdict !== 'INCONCLUSIVO') return false;
  if (!(options.confidence === 'high' || options.confidence === 'medium')) return false;
  if (options.policy?.skipDetectors.some((detector) => detector.toLowerCase() === id)) return false;
  return true;
}
