export const TRIAGE_USAGE = `triage — classifica alerta Telegram com histórico Elastic (read-only)

Usage:
  npm run triage --prefix support-analyst -- --from-telegram "<texto colado>" [--env prd|dev]
  npm run triage --prefix support-analyst -- --last 20 [--env prd|dev]
  npm run triage --prefix support-analyst -- --fixture <arquivo.json>   # offline, sem Elastic
  npm run triage --prefix support-analyst -- --help

Notas:
  - Não responde no Telegram; não escreve no Elastic.
  - Credenciais: deploy/runtime/support-analyst-<env>.env (SUPPORT_ANALYST_*).
  - Saída local: deploy/runtime/support-analyst/triage/`;

export type TriageCliMode =
  | { ok: true; mode: 'from-telegram'; text: string; environment: 'dev' | 'prd' }
  | { ok: true; mode: 'last'; limit: number; environment: 'dev' | 'prd' }
  | { ok: true; mode: 'fixture'; file: string }
  | { ok: true; mode: 'help' }
  | { ok: false; reason: string };

function readFlag(args: string[], name: string): string | undefined {
  const index = args.indexOf(name);
  if (index < 0) return undefined;
  return args[index + 1];
}

export function parseTriageArgs(args: string[], defaultEnvironment: 'dev' | 'prd' = 'prd'): TriageCliMode {
  if (args.includes('--help') || args.length === 0) return { ok: true, mode: 'help' };

  const envRaw = readFlag(args, '--env') ?? defaultEnvironment;
  if (envRaw !== 'dev' && envRaw !== 'prd') return { ok: false, reason: '--env deve ser dev ou prd' };

  const fixture = readFlag(args, '--fixture');
  if (fixture) return { ok: true, mode: 'fixture', file: fixture };

  const fromTelegram = readFlag(args, '--from-telegram');
  if (fromTelegram !== undefined) {
    if (!fromTelegram.trim()) return { ok: false, reason: '--from-telegram exige o texto do alerta' };
    return { ok: true, mode: 'from-telegram', text: fromTelegram, environment: envRaw };
  }

  const lastRaw = readFlag(args, '--last');
  if (lastRaw !== undefined) {
    const limit = Number(lastRaw);
    if (!Number.isInteger(limit) || limit < 1 || limit > 50) {
      return { ok: false, reason: '--last deve ser inteiro entre 1 e 50' };
    }
    return { ok: true, mode: 'last', limit, environment: envRaw };
  }

  return { ok: false, reason: 'informe --from-telegram, --last ou --fixture' };
}
