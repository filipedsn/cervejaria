import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { ROOT } from './config.mjs';
import { firstLine, run } from './exec.mjs';

const psQuote = (value) => `'${String(value).replace(/'/g, "''")}'`;
const psArg = (value) => (/^-[A-Za-z]+$/.test(value) ? value : psQuote(value));
function powershellCommand(path, args = []) {
  const call = [psQuote(path), ...args.map(psArg)].join(' ');
  return [
    '-NoProfile',
    '-ExecutionPolicy',
    'Bypass',
    '-Command',
    `[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false); try { & ${call}; exit $LASTEXITCODE } catch { [Console]::Error.WriteLine($_.Exception.Message); exit 1 }`,
  ];
}

export const AGENT_TASK_NAME = 'QuiverTap-SupportAnalyst-Agent-Pilot';
export const AGENT_DISABLE_WORD = 'DESLIGAR';
export const CASE_STEM_RE = /^case-\d{8}-\d{6}-[A-Za-z0-9_-]{1,64}$/;
export const FLAG_KEYS = Object.freeze({
  enabled: 'SUPPORT_ANALYST_AGENT_ENABLED',
  planeCreate: 'SUPPORT_ANALYST_AGENT_PLANE_CREATE',
  telegram: 'SUPPORT_ANALYST_AGENT_TELEGRAM',
  llm: 'SUPPORT_ANALYST_LLM_ENABLED',
});

const ENV_FILE = () => join(ROOT, 'deploy', 'runtime', 'support-analyst-prd.env');
const CASES_DIR = () => join(ROOT, 'deploy', 'runtime', 'support-analyst', 'agent-cases');
const CYCLE_SCRIPT = () => join(ROOT, 'scripts', 'support-analyst', 'run-agent-pilot-cycle.ps1');
const INSTALL_SCRIPT = () => join(ROOT, 'scripts', 'support-analyst', 'install-agent-pilot-task.ps1');
const FEEDBACK_SCRIPT = () => join(ROOT, 'support-analyst', 'package.json');

function parseEnvFile(text) {
  const values = {};
  for (const line of String(text ?? '').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq < 1) continue;
    values[trimmed.slice(0, eq).trim()] = trimmed.slice(eq + 1).trim();
  }
  return values;
}

function readEnvFlags() {
  const file = ENV_FILE();
  if (!existsSync(file)) {
    return {
      present: false,
      enabled: true,
      planeCreate: false,
      telegram: false,
      llm: false,
    };
  }
  const values = parseEnvFile(readFileSync(file, 'utf8'));
  const bool = (key, fallback = false) => {
    const raw = values[key];
    if (raw === 'true') return true;
    if (raw === 'false') return false;
    return fallback;
  };
  return {
    present: true,
    // Ausente = ligado (compatível com env antigo do piloto).
    enabled: bool(FLAG_KEYS.enabled, true),
    planeCreate: bool(FLAG_KEYS.planeCreate, false),
    telegram: bool(FLAG_KEYS.telegram, false),
    llm: bool(FLAG_KEYS.llm, false),
  };
}

function upsertEnvFlags(patch) {
  const file = ENV_FILE();
  mkdirSync(join(ROOT, 'deploy', 'runtime'), { recursive: true });
  const existing = existsSync(file) ? readFileSync(file, 'utf8') : '';
  const lines = existing ? existing.split(/\r?\n/) : [];
  const set = new Map(Object.entries(patch).map(([k, v]) => [k, String(v)]));
  const seen = new Set();
  const next = lines.map((line) => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) return line;
    const eq = trimmed.indexOf('=');
    if (eq < 1) return line;
    const key = trimmed.slice(0, eq).trim();
    if (!set.has(key)) return line;
    seen.add(key);
    return `${key}=${set.get(key)}`;
  });
  for (const [key, value] of set) {
    if (!seen.has(key)) next.push(`${key}=${value}`);
  }
  if (!next.some((l) => l.startsWith('SUPPORT_ANALYST_ENV='))) next.unshift('SUPPORT_ANALYST_ENV=prd');
  writeFileSync(file, `${next.filter((l, i) => !(l === '' && next[i - 1] === '')).join('\n').replace(/\n*$/, '\n')}`, 'utf8');
  return readEnvFlags();
}

async function queryTask() {
  const script = `
$ErrorActionPreference = 'Stop'
$name = '${AGENT_TASK_NAME}'
$task = Get-ScheduledTask -TaskName $name -ErrorAction SilentlyContinue
if (-not $task) {
  Write-Output (@{ present = $false; enabled = $false; state = 'Absent'; lastRun = $null; lastResult = $null } | ConvertTo-Json -Compress)
  exit 0
}
$info = Get-ScheduledTaskInfo -TaskName $name
$last = $info.LastRunTime
$lastIso = if ($last -and $last.Year -gt 2000) { $last.ToUniversalTime().ToString('o') } else { $null }
Write-Output (@{
  present = $true
  enabled = ($task.State -ne 'Disabled')
  state = [string]$task.State
  lastRun = $lastIso
  lastResult = [int]$info.LastTaskResult
} | ConvertTo-Json -Compress)
`;
  const result = await run('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', script], {
    timeoutMs: 20_000,
  });
  if (result.code !== 0) {
    throw new Error(firstLine(result.stderr) || 'Não foi possível ler a tarefa do agente.');
  }
  return JSON.parse(result.stdout.trim() || '{}');
}

function listCases(limit = 40, dir = CASES_DIR()) {
  if (!existsSync(dir)) return [];
  const stems = new Map();
  for (const name of readdirSync(dir)) {
    const m = name.match(/^(case-\d{8}-\d{6}-[A-Za-z0-9_-]{1,64})\.(json|md)$/);
    if (!m) continue;
    const stem = m[1];
    const ext = m[2];
    const info = statSync(join(dir, name));
    const entry = stems.get(stem) ?? { id: stem, hasJson: false, hasMd: false, mtimeMs: 0 };
    if (ext === 'json') entry.hasJson = true;
    if (ext === 'md') entry.hasMd = true;
    entry.mtimeMs = Math.max(entry.mtimeMs, info.mtimeMs);
    stems.set(stem, entry);
  }
  const items = [...stems.values()]
    .sort((a, b) => b.mtimeMs - a.mtimeMs)
    .slice(0, limit)
    .map((entry) => {
      let summary = {
        id: entry.id,
        at: new Date(entry.mtimeMs).toISOString(),
        verdict: null,
        confidence: null,
        detectorId: null,
        title: null,
        llmStatus: null,
        planeStatus: null,
        handoffId: null,
      };
      if (entry.hasJson) {
        try {
          const raw = JSON.parse(readFileSync(join(dir, `${entry.id}.json`), 'utf8'));
          summary = {
            ...summary,
            verdict: raw.verdict ?? raw.triage?.verdict ?? null,
            confidence: raw.confidence ?? raw.triage?.confidence ?? null,
            detectorId: raw.handoff?.detectorId ?? null,
            title: raw.handoff?.title ?? null,
            llmStatus: raw.llmStatus ?? null,
            planeStatus: raw.plane?.status ?? null,
            handoffId: raw.handoffId ?? raw.handoff?.handoffId ?? null,
            at: raw.generatedAt ?? summary.at,
          };
        } catch {
          /* keep filesystem summary */
        }
      }
      return summary;
    });
  return items;
}

export function resolveCasePaths(id) {
  if (!CASE_STEM_RE.test(id)) return null;
  const dir = CASES_DIR();
  const json = join(dir, `${id}.json`);
  const md = join(dir, `${id}.md`);
  if (!existsSync(json) && !existsSync(md)) return null;
  if (basename(json) !== `${id}.json` || basename(md) !== `${id}.md`) return null;
  return { json: existsSync(json) ? json : null, md: existsSync(md) ? md : null };
}

export function readCase(id) {
  const paths = resolveCasePaths(id);
  if (!paths) return null;
  const out = { id, json: null, markdown: null };
  if (paths.json) {
    out.json = JSON.parse(readFileSync(paths.json, 'utf8'));
  }
  if (paths.md) {
    out.markdown = readFileSync(paths.md, 'utf8').slice(0, 80_000);
  }
  return out;
}

/** Visão agregada para o painel (sem segredos). */
export async function agentView() {
  let task;
  try {
    task = await queryTask();
  } catch (error) {
    task = { present: false, enabled: false, state: 'Error', lastRun: null, lastResult: null, error: error.message };
  }
  const flags = readEnvFlags();
  const cases = listCases();
  const softOff = flags.enabled === false;
  const taskOff = task.present && !task.enabled;
  const level = !task.present && softOff ? 'off' : !task.present ? 'warn' : softOff || taskOff ? 'off' : 'ok';
  const title = softOff
    ? 'Agente local: pausado'
    : !task.present
      ? 'Agente local: tarefa não instalada'
      : task.enabled
        ? 'Agente local: ligado'
        : 'Agente local: desligado';
  const subtitle = softOff
    ? 'Interruptor soft OFF (SUPPORT_ANALYST_AGENT_ENABLED=false). Mesmo com a tarefa Windows ligada, o ciclo não processa.'
    : !task.present
      ? 'Instale a tarefa Windows do piloto (TAP-204) ou use “Instalar tarefa”.'
      : task.enabled
        ? 'A cada 15 min o PC puxa handoffs do VPS e processa em modo shadow (conforme as flags).'
        : 'A tarefa Windows está desligada. Nenhum ciclo automático roda.';
  return {
    taskName: AGENT_TASK_NAME,
    level,
    title,
    subtitle,
    task,
    flags,
    cases: {
      total: cases.length,
      items: cases,
    },
    scripts: {
      cycle: existsSync(CYCLE_SCRIPT()),
      install: existsSync(INSTALL_SCRIPT()),
      feedback: existsSync(FEEDBACK_SCRIPT()),
    },
    actions: buildActions(task, flags),
  };
}

function buildActions(task, flags) {
  const actions = [];
  const running = Boolean(flags.enabled) && Boolean(task.present ? task.enabled : flags.enabled);
  if (!task.present && existsSync(INSTALL_SCRIPT())) {
    actions.push({ name: 'agent.installTask', label: 'Instalar tarefa', confirm: 'simple', primary: true });
  }
  if (!running) {
    actions.push({ name: 'agent.enable', label: 'Ligar agente', confirm: 'simple', primary: true });
  } else {
    actions.push({ name: 'agent.disable', label: 'Desligar agente', confirm: 'agent-disable' });
  }
  if (existsSync(CYCLE_SCRIPT()) && flags.enabled !== false) {
    actions.push({ name: 'agent.runOnce', label: 'Rodar ciclo agora', confirm: 'simple' });
  }
  actions.push({
    name: 'agent.setFlags',
    label: 'Salvar flags',
    confirm: 'agent-flags',
    params: {
      planeCreate: flags.planeCreate,
      telegram: flags.telegram,
      llm: flags.llm,
    },
  });
  return actions;
}

/** Enable/Disable-ScheduledTask com UAC quando o ACL da tarefa exige admin. */
async function toggleTaskElevated(enable) {
  const verb = enable ? 'Enable-ScheduledTask' : 'Disable-ScheduledTask';
  const check = enable
    ? `if ((Get-ScheduledTask -TaskName '${AGENT_TASK_NAME}').State -eq 'Disabled') { throw 'ainda desligada' }`
    : `if ((Get-ScheduledTask -TaskName '${AGENT_TASK_NAME}').State -ne 'Disabled') { throw 'ainda ligada' }`;
  const log = join(ROOT, 'deploy', 'runtime', 'support-analyst', 'agent-task-toggle.log');
  mkdirSync(join(ROOT, 'deploy', 'runtime', 'support-analyst'), { recursive: true });
  const remote = `
$ErrorActionPreference = 'Stop'
try {
  ${verb} -TaskName '${AGENT_TASK_NAME}' | Out-Null
  ${check}
  Set-Content -LiteralPath '${log.replace(/'/g, "''")}' -Value 'OK' -Encoding utf8
  exit 0
} catch {
  Set-Content -LiteralPath '${log.replace(/'/g, "''")}' -Value $_.Exception.Message -Encoding utf8
  exit 1
}
`.trim();
  const result = await run(
    'powershell.exe',
    [
      '-NoProfile',
      '-ExecutionPolicy',
      'Bypass',
      '-Command',
      `Start-Process -FilePath powershell.exe -Verb RunAs -Wait -PassThru -ArgumentList @('-NoProfile','-ExecutionPolicy','Bypass','-Command', ${psQuote(remote)}) | ForEach-Object { exit $_.ExitCode }`,
    ],
    { timeoutMs: 120_000 },
  );
  if (result.code !== 0) {
    const detail = existsSync(log) ? firstLine(readFileSync(log, 'utf8')) : firstLine(result.stderr);
    throw new Error(detail || `Não foi possível ${enable ? 'ligar' : 'desligar'} a tarefa (UAC/admin).`);
  }
}

async function mustPs(scriptPath, args, what, timeoutMs = 180_000) {
  if (!existsSync(scriptPath)) throw new Error(`${what}: script ausente. Atualize a pasta do projeto (git pull).`);
  const result = await run('powershell.exe', powershellCommand(scriptPath, args), { cwd: ROOT, timeoutMs });
  if (result.code !== 0) throw new Error(firstLine(result.stderr) || firstLine(result.stdout) || `${what} falhou.`);
  return result;
}

export async function enableAgentTask() {
  upsertEnvFlags({ [FLAG_KEYS.enabled]: 'true' });
  const task = await queryTask().catch(() => ({ present: false, enabled: false }));
  if (task.present && !task.enabled) {
    const result = await run(
      'powershell.exe',
      [
        '-NoProfile',
        '-ExecutionPolicy',
        'Bypass',
        '-Command',
        `Enable-ScheduledTask -TaskName '${AGENT_TASK_NAME}'; if ((Get-ScheduledTask -TaskName '${AGENT_TASK_NAME}').State -eq 'Disabled') { throw 'ainda desligada' }`,
      ],
      { timeoutMs: 20_000 },
    );
    if (result.code !== 0) {
      try {
        await toggleTaskElevated(true);
      } catch (error) {
        throw new Error(
          `${firstLine(result.stderr) || 'Sem permissão na tarefa Windows.'} Interruptor soft ligado; para a tarefa: ${error.message}`,
        );
      }
    }
  }
  return 'Agente local ligado (env + tarefa quando possível). Ciclos a cada 15 min voltam a processar.';
}

export async function disableAgentTask() {
  // Sempre funciona sem admin: o ciclo agendado sai no início.
  upsertEnvFlags({ [FLAG_KEYS.enabled]: 'false' });
  const task = await queryTask().catch(() => ({ present: false, enabled: false }));
  if (task.present && task.enabled) {
    const result = await run(
      'powershell.exe',
      [
        '-NoProfile',
        '-ExecutionPolicy',
        'Bypass',
        '-Command',
        `Disable-ScheduledTask -TaskName '${AGENT_TASK_NAME}'; if ((Get-ScheduledTask -TaskName '${AGENT_TASK_NAME}').State -ne 'Disabled') { throw 'ainda ligada' }`,
      ],
      { timeoutMs: 20_000 },
    );
    if (result.code !== 0) {
      try {
        await toggleTaskElevated(false);
      } catch {
        return 'Agente pausado pelo interruptor soft (SUPPORT_ANALYST_AGENT_ENABLED=false). A tarefa Windows ainda aparece ligada — aceite o UAC na próxima tentativa ou ignore: o ciclo não processa nada.';
      }
    }
  }
  return 'Agente local desligado. Nenhum ciclo processa handoffs até você ligar de novo.';
}

export async function installAgentTask() {
  await mustPs(INSTALL_SCRIPT(), ['-Install'], 'Instalar tarefa do agente', 60_000);
  return 'Tarefa do agente instalada (a cada 15 min + no logon).';
}

export async function runAgentOnce() {
  await mustPs(CYCLE_SCRIPT(), ['-EnvName', 'prd'], 'Ciclo do agente', 300_000);
  return 'Ciclo do agente concluído (pull + agent:once). Veja os casos abaixo.';
}

export function setAgentFlags(params) {
  const planeCreate = params.planeCreate === true || params.planeCreate === 'true';
  const telegram = params.telegram === true || params.telegram === 'true';
  const llm = params.llm === true || params.llm === 'true';
  upsertEnvFlags({
    [FLAG_KEYS.planeCreate]: planeCreate ? 'true' : 'false',
    [FLAG_KEYS.telegram]: telegram ? 'true' : 'false',
    [FLAG_KEYS.llm]: llm ? 'true' : 'false',
  });
  const bits = [
    `Plane create=${planeCreate ? 'ON' : 'OFF'}`,
    `Telegram agente=${telegram ? 'ON' : 'OFF'}`,
    `LLM=${llm ? 'ON' : 'OFF'}`,
  ];
  return `Flags do agente atualizadas: ${bits.join(', ')}.`;
}

export async function submitAgentFeedback(params) {
  const handoffId = String(params.handoffId ?? '').trim();
  const rating = String(params.rating ?? '').trim().toUpperCase();
  if (!/^[A-Za-z0-9_-]{4,64}$/.test(handoffId)) throw new Error('handoffId inválido.');
  if (!['USEFUL', 'PARTIAL', 'WRONG'].includes(rating)) throw new Error('Avaliação inválida (USEFUL, PARTIAL ou WRONG).');
  const comment = String(params.comment ?? '').trim().slice(0, 240);
  const args = ['run', 'agent:feedback', '--prefix', 'support-analyst', '--', handoffId, rating];
  if (comment) args.push('--comment', comment);
  const result = await run('npm', args, { cwd: ROOT, timeoutMs: 60_000 });
  if (result.code !== 0) throw new Error(firstLine(result.stderr) || firstLine(result.stdout) || 'Feedback falhou.');
  return `Feedback ${rating} registrado para ${handoffId}.`;
}

/** Exposto para testes sem tocar no Task Scheduler. */
export const _test = { parseEnvFile, listCases, CASE_STEM_RE, readEnvFlags, upsertEnvFlags, ENV_FILE, CASES_DIR };
