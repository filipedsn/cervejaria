import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { readAnalystConfig, requireRuntimeElasticsearchConfig } from '../config.js';
import { sanitizeFreeText } from '../privacy/sanitize.js';
import { ElasticsearchSources } from '../sources/index.js';
import { TRIAGE_USAGE, parseTriageArgs } from './args.js';
import { alertDocumentToHistory, emptyEvidence, evidenceFromHistory, gatherEvidence } from './evidence.js';
import { formatTriageMarkdown, formatTriageSummaryLine } from './format.js';
import { evaluateTriage } from './heuristics.js';
import { parseTelegramAlert } from './parse-telegram.js';
import { defaultTriageDir, repositoryRoot, saveTriage } from './store.js';
import type { AlertHistoryEntry, CorrelatedEvidence, ParsedTelegramAlert, TriageResult } from './types.js';

type Env = Record<string, string | undefined>;

export type TriageDependencies = {
  env: Env;
  now?: () => Date;
  out?: (text: string) => void;
  err?: (text: string) => void;
  triageDir?: string;
  loadEnvFile?: (environment: 'dev' | 'prd') => Promise<Env | undefined>;
  sources?: (env: Env) => ElasticsearchSources;
};

/** Parses KEY=VALUE lines (same rules as journey). Values are never printed. */
export function parseEnvFile(content: string): Env {
  const env: Env = {};
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq < 1) continue;
    let value = trimmed.slice(eq + 1).trim();
    if (value.length >= 2 && (value[0] === '"' || value[0] === "'") && value.endsWith(value[0]!)) {
      value = value.slice(1, -1);
    }
    env[trimmed.slice(0, eq).trim()] = value;
  }
  return env;
}

async function defaultLoadEnvFile(environment: 'dev' | 'prd'): Promise<Env | undefined> {
  try {
    return parseEnvFile(await readFile(join(repositoryRoot(), 'deploy', 'runtime', `support-analyst-${environment}.env`), 'utf8'));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
}

function analystOnly(env: Env): Env {
  return Object.fromEntries(Object.entries(env).filter(([name]) => name.startsWith('SUPPORT_ANALYST_')));
}

type FixtureFile = {
  parsed?: Partial<ParsedTelegramAlert> & { rawText?: string };
  telegram?: string;
  history?: AlertHistoryEntry[];
  evidence?: Partial<CorrelatedEvidence>;
  focusTimestamp?: string;
  generatedAt?: string;
};

function buildCaseFromFixture(fixture: FixtureFile): { result: TriageResult } {
  const parsed = fixture.telegram
    ? parseTelegramAlert(fixture.telegram)
    : ({
        channel: 'UNKNOWN',
        recovered: false,
        ...fixture.parsed,
        rawText: fixture.parsed?.rawText ?? JSON.stringify(fixture.parsed ?? {}),
      } as ParsedTelegramAlert);

  const history = fixture.history ?? [];
  const evidence = evidenceFromHistory(history, parsed, fixture.evidence ?? emptyEvidence());
  const triageCase = {
    parsed,
    history,
    evidence,
    focusTimestamp: fixture.focusTimestamp,
  };
  return { result: evaluateTriage(triageCase, fixture.generatedAt) };
}

async function resolveEnv(
  deps: TriageDependencies,
  environment: 'dev' | 'prd',
): Promise<{ ok: true; env: Env } | { ok: false; reason: string }> {
  let env = analystOnly(deps.env);
  if (env.SUPPORT_ANALYST_ENV !== environment || !env.SUPPORT_ANALYST_ES_API_KEY) {
    const fromFile = await (deps.loadEnvFile ?? defaultLoadEnvFile)(environment);
    if (!fromFile) {
      return {
        ok: false,
        reason: `credencial ausente; crie deploy/runtime/support-analyst-${environment}.env`,
      };
    }
    env = { ...analystOnly(fromFile) };
  }
  if (env.SUPPORT_ANALYST_ENV !== environment) {
    return { ok: false, reason: `SUPPORT_ANALYST_ENV do arquivo difere de --env ${environment}` };
  }
  return { ok: true, env };
}

async function emitResult(
  deps: TriageDependencies,
  result: TriageResult,
  now: Date,
): Promise<void> {
  const out = deps.out ?? ((text: string) => process.stdout.write(text));
  const markdown = formatTriageMarkdown(result);
  out(`${formatTriageSummaryLine(result)}\n`);
  out(`${markdown}\n`);
  const dir = deps.triageDir ?? defaultTriageDir();
  const saved = await saveTriage(dir, result, markdown, now);
  out(`Arquivos: ${saved.mdPath}\n${saved.jsonPath}\n`);
}

export async function runTriage(args: string[], deps: TriageDependencies): Promise<number> {
  const out = deps.out ?? ((text: string) => process.stdout.write(text));
  const err = deps.err ?? ((text: string) => process.stderr.write(text));
  const now = deps.now?.() ?? new Date();
  const defaultEnvironment = deps.env.SUPPORT_ANALYST_ENV === 'dev' ? 'dev' : 'prd';
  const parsedArgs = parseTriageArgs(args, defaultEnvironment);
  if (!parsedArgs.ok) {
    err(`triage: ${parsedArgs.reason}\n\n${TRIAGE_USAGE}\n`);
    return 2;
  }
  if (parsedArgs.mode === 'help') {
    out(`${TRIAGE_USAGE}\n`);
    return 0;
  }

  if (parsedArgs.mode === 'fixture') {
    try {
      const fixture = JSON.parse(await readFile(parsedArgs.file, 'utf8')) as FixtureFile;
      const { result } = buildCaseFromFixture(fixture);
      await emitResult(deps, result, now);
      return 0;
    } catch (error) {
      err(`triage: falha no fixture: ${sanitizeFreeText(error instanceof Error ? error.message : String(error), 300)}\n`);
      return 2;
    }
  }

  const resolved = await resolveEnv(deps, parsedArgs.environment);
  if (!resolved.ok) {
    err(`triage: ${resolved.reason}\n`);
    return 2;
  }
  const analyst = readAnalystConfig(resolved.env);
  const runtime = analyst.ok ? requireRuntimeElasticsearchConfig(analyst.config, resolved.env) : analyst;
  if (!runtime.ok) {
    err(`triage: configuração inválida: ${runtime.reason}\n`);
    return 2;
  }

  const sources = deps.sources
    ? deps.sources(resolved.env)
    : ElasticsearchSources.fromConfig(runtime.config, resolved.env);

  try {
    if (parsedArgs.mode === 'from-telegram') {
      const parsed = parseTelegramAlert(parsedArgs.text);
      if (parsed.environment && parsed.environment !== parsedArgs.environment && (parsed.environment === 'dev' || parsed.environment === 'prd')) {
        err(`triage: aviso: mensagem indica ambiente ${parsed.environment}, consulta em ${parsedArgs.environment}\n`);
      }
      const gathered = await gatherEvidence({ sources, parsed, now });
      const result = evaluateTriage({
        parsed,
        history: gathered.history,
        evidence: gathered.evidence,
        focusTimestamp: gathered.focusTimestamp,
      });
      await emitResult(deps, result, now);
      return 0;
    }

    const to = now.toISOString();
    const from = new Date(now.getTime() - 24 * 3_600_000).toISOString();
    const docs = await sources.findAlertEvents({ range: { from, to }, limit: Math.min(50, Math.max(parsedArgs.limit, 1)) });
    const newestFirst = [...docs].reverse().slice(0, parsedArgs.limit);
    if (newestFirst.length === 0) {
      out('triage: nenhum alerta nas últimas 24h neste ambiente.\n');
      return 0;
    }

    let exit = 0;
    for (const doc of newestFirst) {
      const historyEntry = alertDocumentToHistory(doc);
      const ruleName = historyEntry?.ruleName;
      const synthetic = parseTelegramAlert(
        [
          '[KIBANA]',
          `Estado: ${historyEntry?.alertState ?? 'active'}`,
          `Ambiente: ${parsedArgs.environment}`,
          ruleName ? `Regra: ${ruleName}` : '',
          historyEntry?.timestamp ? `Horario: ${historyEntry.timestamp}` : '',
        ]
          .filter(Boolean)
          .join('\n'),
      );
      const gathered = await gatherEvidence({
        sources,
        parsed: synthetic,
        now,
        focusTimestamp: historyEntry?.timestamp,
      });
      const result = evaluateTriage({
        parsed: synthetic,
        history: gathered.history,
        evidence: gathered.evidence,
        focusTimestamp: gathered.focusTimestamp,
      });
      await emitResult(deps, result, now);
      out('---\n');
    }
    return exit;
  } catch (error) {
    err(
      `triage: falha ao consultar Elastic ${parsedArgs.environment.toUpperCase()}: ${sanitizeFreeText(
        error instanceof Error ? error.message : String(error),
        300,
      )}\n`,
    );
    return 1;
  }
}
