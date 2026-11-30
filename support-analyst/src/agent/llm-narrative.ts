import type { LocalLlmConfig } from '../config.js';
import { sanitizeFreeText } from '../privacy/sanitize.js';
import type { TriageResult } from '../triage/types.js';
import type { WatchHandoff } from '../handoff/types.js';

export type NarrativeResult =
  | { status: 'ok'; text: string }
  | { status: 'skipped'; reason: string }
  | { status: 'failed'; reason: string };

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

/** Short Ollama narrative for the agent case. Fail-soft; never authority for the verdict. */
export async function generateAgentNarrative(options: {
  config: LocalLlmConfig;
  handoff: WatchHandoff;
  triage: TriageResult;
  fetchImpl?: FetchLike;
}): Promise<NarrativeResult> {
  if (!options.config.enabled) return { status: 'skipped', reason: 'llm disabled' };
  const prompt = [
    'Você é um analista de suporte do Quiver Tap. Em português, em no máximo 6 frases,',
    'explique o alerta abaixo para um humano. Não invente causa raiz absoluta.',
    'Não proponha restart, deploy, SQL, credenciais ou ações em produção.',
    'Não mencione e-mails, IPs ou nomes de pessoas.',
    '',
    `Detector: ${options.handoff.detectorId}`,
    `Severidade: ${options.handoff.severity}`,
    `Veredito determinístico: ${options.triage.verdict} (${options.triage.confidence})`,
    `Detalhe: ${sanitizeFreeText(options.handoff.detail, 300)}`,
    `Razões: ${options.triage.reasons.map((r) => sanitizeFreeText(r, 160)).join('; ')}`,
    `Próximos checks: ${options.triage.nextChecks.map((c) => sanitizeFreeText(c, 160)).join('; ')}`,
  ].join('\n');

  const fetchImpl = options.fetchImpl ?? fetch;
  try {
    const response = await fetchImpl(`${options.config.endpoint.replace(/\/+$/, '')}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: options.config.model,
        stream: false,
        messages: [{ role: 'user', content: prompt }],
        options: { temperature: 0.1, num_ctx: Math.min(options.config.numCtx, 4096), num_predict: 400 },
        keep_alive: options.config.keepAlive,
      }),
      signal: AbortSignal.timeout(options.config.timeoutMs),
    });
    if (!response.ok) return { status: 'failed', reason: `ollama HTTP ${response.status}` };
    const json = (await response.json()) as { message?: { content?: string } };
    const text = sanitizeFreeText(json.message?.content?.trim() ?? '', 1200);
    if (!text) return { status: 'failed', reason: 'empty llm response' };
    return { status: 'ok', text };
  } catch (error) {
    const timeout = error instanceof Error && error.name === 'AbortError';
    return { status: 'failed', reason: timeout ? 'timeout' : sanitizeFreeText(error instanceof Error ? error.message : String(error), 200) };
  }
}
