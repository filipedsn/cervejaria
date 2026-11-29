import type { ReleaseInfoConfig } from '../config.js';
import { readReleaseInfoConfig } from '../config.js';

export type AgentActionsConfig = {
  planeCreateEnabled: boolean;
  planeProjectId: string;
  planeBacklogStateId: string;
  planeLabelIds: string[];
  maxPlaneCreatesPerHour: number;
  telegramAgentEnabled: boolean;
  releaseInfo: ReleaseInfoConfig;
};

type Env = Record<string, string | undefined>;

const TAP_PROJECT = '36c2326b-07fc-44e6-9f16-4176c7f5fae0';
const BACKLOG = '78f65696-dd51-48f5-a806-4ee5044bd532';
const LABEL_SUPPORT = '8b0f1664-427b-4d80-8412-44c98e477556';
const LABEL_OBS = 'd169ff78-22b2-414c-a32d-3f2f06a89843';

export function readAgentActionsConfig(env: Env): { ok: true; config: AgentActionsConfig } | { ok: false; reason: string } {
  const release = readReleaseInfoConfig(env);
  if (!release.ok) return release;
  const planeCreate = env.SUPPORT_ANALYST_AGENT_PLANE_CREATE ?? 'false';
  if (planeCreate !== 'true' && planeCreate !== 'false') {
    return { ok: false, reason: 'SUPPORT_ANALYST_AGENT_PLANE_CREATE must be true or false' };
  }
  const telegramAgent = env.SUPPORT_ANALYST_AGENT_TELEGRAM ?? 'false';
  if (telegramAgent !== 'true' && telegramAgent !== 'false') {
    return { ok: false, reason: 'SUPPORT_ANALYST_AGENT_TELEGRAM must be true or false' };
  }
  const max = Number(env.SUPPORT_ANALYST_AGENT_PLANE_MAX_PER_HOUR ?? '5');
  if (!Number.isSafeInteger(max) || max < 1 || max > 30) {
    return { ok: false, reason: 'SUPPORT_ANALYST_AGENT_PLANE_MAX_PER_HOUR must be 1..30' };
  }
  const planeProjectId = env.SUPPORT_ANALYST_PLANE_PROJECT_ID?.trim() || TAP_PROJECT;
  const planeBacklogStateId = env.SUPPORT_ANALYST_PLANE_BACKLOG_STATE_ID?.trim() || BACKLOG;
  return {
    ok: true,
    config: {
      planeCreateEnabled: planeCreate === 'true',
      planeProjectId,
      planeBacklogStateId,
      planeLabelIds: [LABEL_SUPPORT, LABEL_OBS],
      maxPlaneCreatesPerHour: max,
      telegramAgentEnabled: telegramAgent === 'true',
      releaseInfo: release.config,
    },
  };
}
