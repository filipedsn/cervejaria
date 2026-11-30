import { createHash } from 'node:crypto';
import { mkdir, open, readFile, readdir, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { sanitizeFreeText } from '../privacy/sanitize.js';
import {
  AGENT_FEEDBACK_SCHEMA_VERSION,
  type AgentFeedback,
  type AgentFeedbackFlag,
  type AgentFeedbackRating,
} from './feedback-types.js';

const ratings = new Set<AgentFeedbackRating>(['USEFUL', 'PARTIAL', 'WRONG']);
const flags = new Set<AgentFeedbackFlag>([
  'VERDICT_WRONG',
  'NARRATIVE_WEAK',
  'NARRATIVE_OVERCLAIM',
  'MISSING_CONTEXT',
  'CHECKS_NOT_USEFUL',
  'OTHER',
]);

const LINE_BYTES = 4_096;
const FILE_BYTES = 2 * 1024 * 1024;

export type AgentFeedbackInput = {
  caseKey: string;
  createdAt: string;
  rating: AgentFeedbackRating;
  flags?: readonly AgentFeedbackFlag[];
  comment?: string;
  handoffId?: string;
  detectorId?: string;
  verdict?: string;
  narrativeSample?: string;
};

export class AgentFeedbackStore {
  readonly path: string;
  readonly lockPath: string;

  constructor(readonly runtimeDir: string) {
    this.path = join(runtimeDir, 'agent', 'feedback.jsonl');
    this.lockPath = join(runtimeDir, 'agent', 'feedback.lock');
  }

  async append(input: AgentFeedbackInput, caseExists: (caseKey: string) => Promise<boolean>): Promise<AgentFeedback> {
    if (!(await caseExists(input.caseKey))) throw new Error('Feedback requires an existing agent case (handoffId or case file stem).');
    const feedback = createAgentFeedback(input);
    const line = `${JSON.stringify(feedback)}\n`;
    if (Buffer.byteLength(line) > LINE_BYTES) throw new Error('Feedback line exceeds its size limit.');
    await mkdir(join(this.runtimeDir, 'agent'), { recursive: true });
    let lock;
    try {
      lock = await open(this.lockPath, 'wx');
      await lock.writeFile(String(process.pid));
      await open(this.path, 'a').then(async (file) => {
        try {
          await file.writeFile(line, 'utf8');
          await file.sync();
        } finally {
          await file.close();
        }
      });
      return feedback;
    } finally {
      await lock?.close();
      await rm(this.lockPath, { force: true });
    }
  }

  async list(): Promise<AgentFeedback[]> {
    try {
      const info = await stat(this.path);
      if (info.size > FILE_BYTES) throw new Error('Agent feedback history exceeds the configured size limit.');
      const text = await readFile(this.path, 'utf8');
      return text
        .split('\n')
        .filter(Boolean)
        .map((line, index) => {
          try {
            return validateAgentFeedback(JSON.parse(line));
          } catch {
            throw new Error(`Agent feedback history is corrupted at line ${index + 1}.`);
          }
        });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
      throw error;
    }
  }
}

export function createAgentFeedback(input: AgentFeedbackInput): AgentFeedback {
  if (!ratings.has(input.rating)) throw new Error('Feedback rating is invalid.');
  if (Number.isNaN(Date.parse(input.createdAt))) throw new Error('Feedback requires a valid createdAt timestamp.');
  if (!input.caseKey.trim()) throw new Error('Feedback requires caseKey.');
  const cleanFlags = [...new Set(input.flags ?? [])].sort() as AgentFeedbackFlag[];
  if (cleanFlags.some((flag) => !flags.has(flag))) throw new Error('Feedback flag is invalid.');
  const comment = input.comment === undefined ? undefined : sanitizeFreeText(input.comment, 1000).replace(/[\r\n\t]/g, ' ').trim();
  const narrativeSample =
    input.narrativeSample === undefined
      ? undefined
      : sanitizeFreeText(input.narrativeSample, 600).replace(/[\r\n]+/g, ' ').trim();
  const material = `${input.caseKey}|${input.createdAt}|${input.rating}|${cleanFlags.join(',')}|${comment ?? ''}|${narrativeSample ?? ''}`;
  return {
    schemaVersion: AGENT_FEEDBACK_SCHEMA_VERSION,
    feedbackId: `afb1:${createHash('sha256').update(material).digest('hex')}`,
    caseKey: input.caseKey.trim(),
    createdAt: input.createdAt,
    rating: input.rating,
    ...(input.handoffId ? { handoffId: input.handoffId } : {}),
    ...(input.detectorId ? { detectorId: input.detectorId } : {}),
    ...(input.verdict ? { verdict: input.verdict } : {}),
    ...(cleanFlags.length ? { flags: cleanFlags } : {}),
    ...(comment ? { comment } : {}),
    ...(narrativeSample ? { narrativeSample } : {}),
  };
}

function validateAgentFeedback(value: unknown): AgentFeedback {
  if (!value || typeof value !== 'object') throw new Error('Invalid feedback.');
  const feedback = value as AgentFeedback;
  if (
    feedback.schemaVersion !== AGENT_FEEDBACK_SCHEMA_VERSION ||
    typeof feedback.feedbackId !== 'string' ||
    typeof feedback.caseKey !== 'string' ||
    !ratings.has(feedback.rating)
  ) {
    throw new Error('Invalid feedback.');
  }
  return feedback;
}

/** Resolves caseKey to a JSON case under agent-cases (by handoffId or filename stem). */
export async function resolveAgentCase(
  casesDir: string,
  caseKey: string,
): Promise<{ path: string; handoffId?: string; detectorId?: string; verdict?: string; narrative?: string } | undefined> {
  let names: string[];
  try {
    names = await readdir(casesDir);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
  const jsonNames = names.filter((name) => name.endsWith('.json') && name.startsWith('case-'));
  for (const name of jsonNames) {
    const stem = name.replace(/\.json$/, '');
    if (stem === caseKey || name.includes(caseKey) || stem.endsWith(`-${caseKey}`)) {
      const path = join(casesDir, name);
      const raw = JSON.parse(await readFile(path, 'utf8')) as {
        handoffId?: string;
        verdict?: string;
        narrative?: string;
        handoff?: { handoffId?: string; detectorId?: string };
      };
      return {
        path,
        handoffId: raw.handoffId ?? raw.handoff?.handoffId,
        detectorId: raw.handoff?.detectorId,
        verdict: raw.verdict,
        narrative: raw.narrative,
      };
    }
  }
  return undefined;
}
