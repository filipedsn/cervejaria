import { createHash } from 'node:crypto';
import { sanitizeFreeText } from '../privacy/sanitize.js';
import type { TriageResult } from '../triage/types.js';
import type { WatchHandoff } from '../handoff/types.js';
import type { AgentActionsConfig } from './actions-config.js';
import type { AgentActionState } from './rate-limit.js';

export type PlaneCreateResult =
  | { status: 'created'; identifier: string; id: string }
  | { status: 'skipped'; reason: string; existing?: string }
  | { status: 'failed'; reason: string };

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export function incidentFingerprint(handoff: WatchHandoff, triage: TriageResult): string {
  return createHash('sha256')
    .update(`${handoff.detectorId}|${triage.verdict}|${handoff.environment}|${handoff.kind}`)
    .digest('hex')
    .slice(0, 24);
}

function shouldCreatePlaneWi(triage: TriageResult, llmValidated: boolean): boolean {
  if (triage.verdict !== 'REAL') return false;
  if (triage.confidence === 'high') return true;
  return triage.confidence === 'medium' && llmValidated;
}

export async function maybeCreatePlaneWorkItem(options: {
  config: AgentActionsConfig;
  state: AgentActionState;
  handoff: WatchHandoff;
  triage: TriageResult;
  llmValidated: boolean;
  casePath?: string;
  now?: Date;
  fetchImpl?: FetchLike;
}): Promise<PlaneCreateResult> {
  if (!options.config.planeCreateEnabled) return { status: 'skipped', reason: 'plane create disabled' };
  if (!options.config.releaseInfo.planeApiKey) return { status: 'skipped', reason: 'SUPPORT_ANALYST_PLANE_API_KEY missing' };
  if (!shouldCreatePlaneWi(options.triage, options.llmValidated)) {
    return { status: 'skipped', reason: 'verdict/confidence gate (need REAL high, or REAL medium + LLM valid)' };
  }

  const now = options.now ?? new Date();
  const fingerprint = incidentFingerprint(options.handoff, options.triage);
  const gate = await options.state.canCreate(fingerprint, options.config.maxPlaneCreatesPerHour, now);
  if (!gate.ok) return { status: 'skipped', reason: gate.reason, existing: gate.existing };

  const name = `[SA] ${options.handoff.severity} ${options.handoff.title}`.slice(0, 200);
  const description_stripped = [
    `Detector: ${options.handoff.detectorId}`,
    `Veredito: ${options.triage.verdict} (${options.triage.confidence})`,
    `Ambiente: ${options.handoff.environment}`,
    `Detalhe: ${sanitizeFreeText(options.handoff.detail, 400)}`,
    `Razões: ${options.triage.reasons.map((r) => sanitizeFreeText(r, 200)).join('; ')}`,
    options.casePath ? `Caso local: ${options.casePath}` : '',
    options.handoff.context?.correlationIds?.length
      ? `correlationId: ${options.handoff.context.correlationIds.join(', ')}`
      : '',
    'Criado pelo agente híbrido (TAP-194). Sem remediação automática.',
  ]
    .filter(Boolean)
    .join('\n');

  const url = `${options.config.releaseInfo.planeUrl}/api/v1/workspaces/${options.config.releaseInfo.planeWorkspace}/projects/${options.config.planeProjectId}/work-items/`;
  const fetchImpl = options.fetchImpl ?? fetch;
  try {
    const response = await fetchImpl(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'X-API-Key': options.config.releaseInfo.planeApiKey,
      },
      body: JSON.stringify({
        name,
        description_stripped,
        priority: options.handoff.severity === 'SEV1' ? 'urgent' : 'high',
        state: options.config.planeBacklogStateId,
        labels: options.config.planeLabelIds,
      }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) {
      const body = await response.text().catch(() => '');
      return { status: 'failed', reason: sanitizeFreeText(`HTTP ${response.status} ${body}`, 300) };
    }
    const json = (await response.json()) as { id?: string; sequence_id?: number; project__identifier?: string };
    const identifier =
      typeof json.sequence_id === 'number'
        ? `${json.project__identifier ?? 'TAP'}-${json.sequence_id}`
        : json.id ?? 'unknown';
    await options.state.recordCreate(fingerprint, identifier, now);
    return { status: 'created', identifier, id: json.id ?? identifier };
  } catch (error) {
    return { status: 'failed', reason: sanitizeFreeText(error instanceof Error ? error.message : String(error), 300) };
  }
}
