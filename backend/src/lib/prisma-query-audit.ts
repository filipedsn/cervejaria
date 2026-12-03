import type { PrismaClient } from '@prisma/client';
import { emitAuditEvent } from './audit/emit-audit-event.js';
import { redactSqlLiterals, redactSqlParams } from './audit/sql-param-redaction.js';
import { getTelemetryContext } from './telemetry-context.js';

type QueryEvent = {
  timestamp: Date;
  query: string;
  params: string;
  duration: number;
  target: string;
};

function auditSqlEnabled(): boolean {
  const flag = process.env.AUDIT_SQL;
  if (flag === 'false' || flag === '0') return false;
  return true;
}

function sampleRate(): number {
  const raw = process.env.AUDIT_SQL_SAMPLE_RATE;
  if (!raw) return 1;
  const n = Number(raw);
  if (Number.isNaN(n) || n <= 0) return 0;
  if (n >= 1) return 1;
  return n;
}

function isReadSql(query: string): boolean {
  return /^\s*(SELECT|SHOW|EXPLAIN)\b/i.test(query);
}

function shouldSkipQuery(query: string): boolean {
  // Evita feedback loop e ruído de health / controle de transação.
  if (/TransacaoLog/i.test(query)) return true;
  if (/\bpg_catalog\b/i.test(query)) return true;
  if (/^\s*(BEGIN|COMMIT|ROLLBACK)\b/i.test(query)) return true;
  return false;
}

export type FormattedSql = {
  statement: string;
  params: string;
  redactedPositions: number[];
  statementState: 'complete' | 'literals_redacted';
};

/**
 * Mascara texto e parâmetros antes de qualquer emissão. Fail-closed: parâmetros
 * que não são uma lista JSON não saem (nunca o texto cru).
 */
export function formatSqlForAudit(query: string, rawParams: string): FormattedSql {
  const literal = redactSqlLiterals(query);
  const statement = literal.text.replace(/\s+/g, ' ').trim().slice(0, 4000);
  let params = '[UNPARSEABLE_PARAMS]';
  let redactedPositions: number[] = [];
  try {
    const parsed = JSON.parse(rawParams) as unknown;
    if (Array.isArray(parsed)) {
      const redacted = redactSqlParams(query, parsed);
      redactedPositions = redacted.redactedPositions;
      params = JSON.stringify(redacted.values).slice(0, 2000);
    }
  } catch {
    // mantém o marcador
  }
  return {
    statement,
    params,
    redactedPositions,
    statementState: literal.literalsRedacted ? 'literals_redacted' : 'complete',
  };
}

/**
 * Liga o evento `query` do Prisma ao audit no mesmo ALS/trace da requisição.
 * Coluna semântica SQL = comando Postgres + parâmetros (não o resumo create/update).
 */
export function attachPrismaQueryAudit(client: PrismaClient): void {
  const withOn = client as PrismaClient & {
    $on(event: 'query', listener: (e: QueryEvent) => void): void;
  };
  withOn.$on('query', (event) => {
    if (!auditSqlEnabled()) return;
    if (shouldSkipQuery(event.query)) return;
    if (isReadSql(event.query)) {
      // Leituras só com AUDIT_SQL_READS=1 (amostra via AUDIT_SQL_SAMPLE_RATE).
      if (process.env.AUDIT_SQL_READS !== '1') return;
      const rate = sampleRate();
      if (rate < 1 && Math.random() >= rate) return;
    }
    // Sem contexto de request (boot, jobs sem enter): ainda emite com slug do ambiente.
    const ctx = getTelemetryContext();
    const { statement, params, redactedPositions, statementState } = formatSqlForAudit(event.query, event.params);
    emitAuditEvent({
      action: isReadSql(event.query) ? 'db.query' : 'db.statement',
      message: statement,
      outcome: 'success',
      slug: ctx?.slug,
      cervejariaId: ctx?.cervejariaId ?? null,
      db: {
        operation: isReadSql(event.query) ? 'query' : 'statement',
        query: `${statement} | params ${params}`.slice(0, 4000),
        durationMs: Math.round(event.duration),
      },
      metadata: {
        dbTarget: event.target,
        params,
        statementState,
        ...(redactedPositions.length > 0 ? { paramsRedacted: redactedPositions } : {}),
      },
    });
  });
}
