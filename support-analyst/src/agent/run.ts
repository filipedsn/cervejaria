import { mkdir, readFile, readdir, rename } from 'node:fs/promises';
import { join } from 'node:path';
import { readLocalLlmConfig } from '../config.js';
import { HANDOFF_SCHEMA_VERSION, type WatchHandoff } from '../handoff/types.js';
import { sanitizeFreeText } from '../privacy/sanitize.js';
import { NotificationService } from '../notify/service.js';
import { readTelegramConfig } from '../config.js';
import { parseEnvFile } from '../triage/run.js';
import { repositoryRoot } from '../triage/store.js';
import { readAgentActionsConfig } from './actions-config.js';
import { AgentFeedbackStore } from './feedback-store.js';
import { processHandoff } from './process.js';
import { AgentActionState } from './rate-limit.js';
import { loadSelectivePolicy } from './selective-policy.js';

type Env = Record<string, string | undefined>;

export const AGENT_USAGE = `agent — processa handoffs do watch VPS no PC (GPU/LLM seletivo)

Usage:
  npm run agent:once --prefix support-analyst -- [--inbox <dir>] [--env prd]
  npm run agent:once --prefix support-analyst -- --fixture <handoff.json>
  npm run agent:once --prefix support-analyst -- --help

Inbox padrão: deploy/runtime/support-analyst/handoffs/inbox
Processados: .../handoffs/processed
Casos: deploy/runtime/support-analyst/agent-cases/

Plane create: SUPPORT_ANALYST_AGENT_PLANE_CREATE=true + PLANE_API_KEY
Telegram [AGENTE]: SUPPORT_ANALYST_AGENT_TELEGRAM=true (+ telegram config)
LLM: SUPPORT_ANALYST_LLM_ENABLED=true (loopback Ollama)`;

export type AgentDependencies = {
  env: Env;
  now?: () => Date;
  out?: (text: string) => void;
  err?: (text: string) => void;
  loadEnvFile?: (environment: 'dev' | 'prd') => Promise<Env | undefined>;
  inboxDir?: string;
  processedDir?: string;
  casesDir?: string;
  runtimeDir?: string;
};

function analystOnly(env: Env): Env {
  return Object.fromEntries(Object.entries(env).filter(([name]) => name.startsWith('SUPPORT_ANALYST_')));
}

async function defaultLoadEnvFile(environment: 'dev' | 'prd'): Promise<Env | undefined> {
  try {
    return parseEnvFile(await readFile(join(repositoryRoot(), 'deploy', 'runtime', `support-analyst-${environment}.env`), 'utf8'));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
}

function isHandoff(value: unknown): value is WatchHandoff {
  if (!value || typeof value !== 'object') return false;
  const record = value as Record<string, unknown>;
  return record.schemaVersion === HANDOFF_SCHEMA_VERSION && typeof record.handoffId === 'string' && typeof record.detectorId === 'string';
}

async function resolveEnv(deps: AgentDependencies, environment: 'dev' | 'prd'): Promise<Env> {
  let env = analystOnly(deps.env);
  if (!env.SUPPORT_ANALYST_ENV) {
    const fromFile = await (deps.loadEnvFile ?? defaultLoadEnvFile)(environment);
    if (fromFile) env = { ...analystOnly(fromFile), ...env };
  }
  if (!env.SUPPORT_ANALYST_ENV) env = { ...env, SUPPORT_ANALYST_ENV: environment };
  return env;
}

export async function runAgent(args: string[], deps: AgentDependencies): Promise<number> {
  const out = deps.out ?? ((text: string) => process.stdout.write(text));
  const err = deps.err ?? ((text: string) => process.stderr.write(text));
  const now = deps.now?.() ?? new Date();
  if (args.includes('--help')) {
    out(`${AGENT_USAGE}\n`);
    return 0;
  }

  const envFlagIndex = args.indexOf('--env');
  const environment = (envFlagIndex >= 0 ? args[envFlagIndex + 1] : 'prd') as 'dev' | 'prd';
  if (environment !== 'dev' && environment !== 'prd') {
    err('agent: --env deve ser dev ou prd\n');
    return 2;
  }

  const env = await resolveEnv(deps, environment);
  const llm = readLocalLlmConfig(env);
  if (!llm.ok) {
    err(`agent: LLM config: ${llm.reason}\n`);
    return 2;
  }
  const actions = readAgentActionsConfig(env);
  if (!actions.ok) {
    err(`agent: actions config: ${actions.reason}\n`);
    return 2;
  }

  const rootRuntime = deps.runtimeDir ?? join(repositoryRoot(), 'deploy', 'runtime', 'support-analyst');
  const inboxDir = deps.inboxDir ?? (args.includes('--inbox') ? args[args.indexOf('--inbox') + 1]! : join(rootRuntime, 'handoffs', 'inbox'));
  const processedDir = deps.processedDir ?? join(rootRuntime, 'handoffs', 'processed');
  const casesDir = deps.casesDir ?? join(rootRuntime, 'agent-cases');
  const actionState = new AgentActionState(rootRuntime);
  const feedbackHistory = await new AgentFeedbackStore(rootRuntime).list().catch(() => []);
  const selectivePolicy = await loadSelectivePolicy(rootRuntime);

  const fixtureIndex = args.indexOf('--fixture');
  const files: string[] = [];
  if (fixtureIndex >= 0) {
    const file = args[fixtureIndex + 1];
    if (!file) {
      err('agent: --fixture exige caminho\n');
      return 2;
    }
    files.push(file);
  } else {
    await mkdir(inboxDir, { recursive: true });
    await mkdir(processedDir, { recursive: true });
    const names = (await readdir(inboxDir)).filter((name) => name.endsWith('.json')).sort();
    files.push(...names.map((name) => join(inboxDir, name)));
  }

  if (files.length === 0) {
    out('agent: inbox vazia\n');
    return 0;
  }

  let telegram: NotificationService | undefined;
  if (actions.config.telegramAgentEnabled) {
    const tg = readTelegramConfig(env);
    if (tg.ok) telegram = new NotificationService({ config: tg.config, runtimeDir: join(rootRuntime, 'agent-notify') });
  }

  let failures = 0;
  for (const file of files) {
    try {
      const raw = JSON.parse(await readFile(file, 'utf8')) as unknown;
      if (!isHandoff(raw)) {
        err(`agent: arquivo inválido ${file}\n`);
        failures += 1;
        continue;
      }
      const result = await processHandoff({
        handoff: raw,
        casesDir,
        llm: llm.config,
        actions: actions.config,
        actionState,
        now,
        feedbackHistory,
        selectivePolicy,
      });
      out(
        `${result.triage.verdict} (${result.triage.confidence}) — ${raw.detectorId} llm=${result.llmStatus} plane=${result.plane.status}${result.plane.status === 'created' ? `:${result.plane.identifier}` : ''}\n`,
      );
      out(`caso: ${result.caseMdPath}\n`);
      if (result.agentTelegramText && telegram) {
        await telegram.send('INFO', result.agentTelegramText, raw.detectorId);
      }
      if (fixtureIndex < 0) {
        await rename(file, join(processedDir, file.split(/[/\\]/).pop()!));
      }
    } catch (error) {
      failures += 1;
      err(`agent: falha em ${file}: ${sanitizeFreeText(error instanceof Error ? error.message : String(error), 300)}\n`);
    }
  }
  return failures > 0 ? 1 : 0;
}
