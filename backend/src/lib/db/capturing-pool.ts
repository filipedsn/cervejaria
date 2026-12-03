import pg from 'pg';
import type { CapturedExecution } from '../functional/action-scope.js';

/**
 * Pool `pg` que captura cada comando com o contexto da ação (nível 1 da
 * especificação funcional). O contexto é lido NA CHAMADA de `query()` /
 * `connect()`: o pg-pool resolve a fila de espera no contexto de quem devolveu
 * a conexão, então ler o contexto dentro do `client.query` atribuiria o comando
 * à ação errada (provado em scripts/obs/prisma-als-concurrency-pg.ts).
 *
 * Usado pelo client Prisma sem Rust (`@prisma/adapter-pg`), em que o adapter
 * chama `pool.query(cfg, values)` fora de transação e `pool.connect()` para
 * transações. Chamadas com callback (uso interno do próprio pg-pool) passam direto.
 */

export type CaptureHooks<S> = {
  /** Escopo da ação no momento da chamada (AsyncLocalStorage). */
  scope: () => S | undefined;
  onExecution: (scope: S | undefined, execution: CapturedExecution) => void;
  /** Início do comando (antes do resultado). */
  onStart?: (scope: S | undefined) => void;
  /** Sequencial de transação dentro do escopo. */
  nextTx?: (scope: S | undefined) => number | undefined;
};

type QueryConfigLike = { text?: string; values?: unknown[] } | string;

function textAndValues(args: unknown[]): { text: string; values: unknown[] } {
  const cfg = args[0] as QueryConfigLike;
  if (typeof cfg === 'string') return { text: cfg, values: Array.isArray(args[1]) ? args[1] as unknown[] : [] };
  const values = Array.isArray(cfg?.values) ? cfg.values : Array.isArray(args[1]) ? args[1] as unknown[] : [];
  return { text: cfg?.text ?? '', values };
}

function errorInfo(error: unknown): { code?: string; message: string } {
  const e = error as { code?: unknown; message?: unknown };
  return {
    ...(typeof e?.code === 'string' ? { code: e.code } : {}),
    message: typeof e?.message === 'string' ? e.message.slice(0, 500) : String(error).slice(0, 500),
  };
}

async function capture<S, R extends { rowCount?: number | null }>(
  hooks: CaptureHooks<S>,
  scope: S | undefined,
  args: unknown[],
  connection: CapturedExecution['connection'],
  tx: number | undefined,
  run: () => Promise<R>,
): Promise<R> {
  const { text, values } = textAndValues(args);
  const startedAt = Date.now();
  const t0 = performance.now();
  const emit = (partial: Pick<CapturedExecution, 'outcome' | 'rowCount' | 'error'>) => {
    try {
      hooks.onExecution(scope, {
        text, values, startedAt, durationMs: Math.round((performance.now() - t0) * 100) / 100, connection,
        ...(tx !== undefined ? { tx } : {}), ...partial,
      });
    } catch { /* fail-open: a captura nunca derruba o comando */ }
  };
  try { hooks.onStart?.(scope); } catch { /* fail-open */ }
  try {
    const result = await run();
    emit({ outcome: 'success', rowCount: result?.rowCount ?? null });
    return result;
  } catch (error) {
    emit({ outcome: 'failure', error: errorInfo(error) });
    throw error;
  }
}

export function createCapturingPool<S>(config: pg.PoolConfig, hooks: CaptureHooks<S>): pg.Pool {
  class CapturingPool extends pg.Pool {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    override query(...args: any[]): any {
      if (typeof args[args.length - 1] === 'function') return (super.query as (...a: unknown[]) => unknown)(...args);
      const scope = hooks.scope();
      return capture(hooks, scope, args, 'pool', undefined, () => (super.query as (...a: unknown[]) => Promise<pg.QueryResult>)(...args));
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    override connect(...args: any[]): any {
      if (typeof args[0] === 'function') return (super.connect as (...a: unknown[]) => unknown)(...args);
      const scope = hooks.scope();
      const tx = hooks.nextTx?.(scope);
      return (super.connect as () => Promise<pg.PoolClient>)().then((conn) => {
        const original = conn.query;
        const release = conn.release;
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (conn as any).query = (...qargs: any[]) => {
          if (typeof qargs[qargs.length - 1] === 'function') return (original as (...a: unknown[]) => unknown).apply(conn, qargs);
          return capture(hooks, scope, qargs, 'transaction', tx, () => (original as (...a: unknown[]) => Promise<pg.QueryResult>).apply(conn, qargs));
        };
        conn.release = (err?: Error | boolean) => {
          conn.query = original;
          conn.release = release;
          return release.call(conn, err);
        };
        return conn;
      });
    }
  }
  return new CapturingPool(config);
}
