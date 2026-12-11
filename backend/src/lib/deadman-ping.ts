/**
 * Batimento externo (dead-man switch). O Elastic, o Kibana e o poller rodam no mesmo VPS: se ele cai
 * inteiro, nenhum alerta sai de dentro dele. Por isso o poller avisa um serviço de fora
 * (ex.: healthchecks.io) a cada poucos minutos. É o serviço externo que manda o aviso quando o
 * batimento para. Não há servidor novo: só uma URL de ping configurada no VPS.
 *
 * Só batemos quando toda a cadeia de alertas está boa:
 * - Elasticsearch respondeu neste ciclo;
 * - nenhum alerta está com entrega pendente;
 * - o Kibana segue avaliando regras;
 * - o Telegram não está em modo de teste em produção.
 * Se qualquer peça falhar, o batimento para e o aviso vem de fora, mesmo que o próprio Telegram esteja quebrado.
 *
 * A URL funciona como segredo (quem a tem consegue bater): ela nunca vai para log, health ou mensagem.
 */
import { heartbeatStale } from './alert-digest.js';
import type { AlertPollerState } from './alert-poller-state.js';

const DEFAULT_INTERVAL_MS = 5 * 60_000;
const MIN_INTERVAL_MS = 60_000;
const PING_TIMEOUT_MS = 10_000;

export type DeadmanBlocker = 'entrega-pendente' | 'kibana-sem-batimento' | 'telegram-em-teste';

/** URL de ping só com https e sem credencial embutida; qualquer outra coisa conta como "não configurado". */
export function deadmanPingUrl(env: NodeJS.ProcessEnv = process.env): string | undefined {
  const raw = env.OBS_DEADMAN_PING_URL?.trim();
  if (!raw) return undefined;
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' || url.username || url.password) return undefined;
    return url.toString();
  } catch {
    return undefined;
  }
}

export function deadmanIntervalMs(env: NodeJS.ProcessEnv = process.env): number {
  const n = env.OBS_DEADMAN_PING_INTERVAL_MS ? parseInt(env.OBS_DEADMAN_PING_INTERVAL_MS, 10) : DEFAULT_INTERVAL_MS;
  return Number.isFinite(n) && n >= MIN_INTERVAL_MS ? n : DEFAULT_INTERVAL_MS;
}

export function deadmanDue(now: Date, state: AlertPollerState, intervalMs: number): boolean {
  const last = state.lastDeadmanPingAt ? Date.parse(state.lastDeadmanPingAt) : NaN;
  return !Number.isFinite(last) || now.getTime() - last >= intervalMs;
}

/** O que impede o batimento agora, ou undefined quando a cadeia de alertas está inteira. */
export function deadmanBlocker(
  now: Date,
  state: AlertPollerState,
  opts: { telegramMode: string; production: boolean },
): DeadmanBlocker | undefined {
  if (Object.keys(state.deliveryFailures ?? {}).length > 0) return 'entrega-pendente';
  if (heartbeatStale(now, state)) return 'kibana-sem-batimento';
  if (opts.production && opts.telegramMode === 'dry-run') return 'telegram-em-teste';
  return undefined;
}

export type DeadmanPing = (url: string) => Promise<void>;

/** GET com prazo; status fora de 2xx é falha. A mensagem de erro nunca carrega a URL. */
export const pingDeadmanUrl: DeadmanPing = async (url) => {
  let res: Response;
  try {
    res = await fetch(url, { method: 'GET', signal: AbortSignal.timeout(PING_TIMEOUT_MS) });
  } catch (err) {
    const name = err instanceof Error ? err.name : 'erro';
    throw new Error(`batimento externo sem resposta (${name})`);
  }
  if (!res.ok) throw new Error(`batimento externo HTTP ${res.status}`);
};

/**
 * Bate no serviço externo quando é a hora e a cadeia está boa. Nunca lança: falha aqui fica no estado
 * e no health, e o próprio serviço externo avisa se os batimentos pararem.
 */
export async function deadmanTick(
  state: AlertPollerState,
  now: Date,
  opts: {
    url: string | undefined;
    intervalMs: number;
    telegramMode: string;
    production: boolean;
    ping?: DeadmanPing;
    log: { warn: (obj: unknown, msg?: string) => void };
  },
): Promise<AlertPollerState> {
  if (!opts.url) return state;
  const blocker = deadmanBlocker(now, state, opts);
  if (blocker) {
    if (state.deadmanBlockedBy !== blocker) {
      opts.log.warn({ blocker }, 'Batimento externo suspenso: a cadeia de alertas não está inteira');
    }
    return { ...state, deadmanBlockedBy: blocker };
  }
  if (!deadmanDue(now, state, opts.intervalMs)) return { ...state, deadmanBlockedBy: undefined };
  try {
    await (opts.ping ?? pingDeadmanUrl)(opts.url);
    return { ...state, deadmanBlockedBy: undefined, lastDeadmanPingAt: now.toISOString(), lastDeadmanPingError: undefined };
  } catch (err) {
    const msg = (err instanceof Error ? err.message : 'falha').slice(0, 120);
    opts.log.warn({ err: msg }, 'Batimento externo falhou; nova tentativa no próximo ciclo');
    return { ...state, deadmanBlockedBy: undefined, lastDeadmanPingError: msg, lastDeadmanPingErrorAt: now.toISOString() };
  }
}
