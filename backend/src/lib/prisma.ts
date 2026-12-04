import { createRequire } from 'node:module';
import type { Prisma } from '@prisma/client';
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import type pg from 'pg';
import { createCapturingPool } from './db/capturing-pool.js';
import { sqlCaptureMode } from './db/sql-capture-mode.js';
import { noteExecutionStart, recordExecution, type ActionScope } from './functional/action-scope.js';
import { observePrismaClient } from './observed-prisma.js';
import { attachPrismaQueryAudit } from './prisma-query-audit.js';
import { getTelemetryContext } from './telemetry-context.js';

function databaseUrlWithPool(url: string | undefined): string | undefined {
  if (!url) return url;
  try {
    const parsed = new URL(url);
    if (!parsed.searchParams.has('connection_limit')) {
      parsed.searchParams.set('connection_limit', '30');
    }
    if (!parsed.searchParams.has('pool_timeout')) {
      parsed.searchParams.set('pool_timeout', '30');
    }
    return parsed.toString();
  } catch {
    return url;
  }
}

const databaseUrl = databaseUrlWithPool(process.env.DATABASE_URL);
// A coluna da entrega é aditiva. Com o caminho canônico desligado, excluí-la
// dos SELECTs escalares padrão para manter compatibilidade com bancos antigos.
const canonicalActivationConfigured = process.env.PDV_CANONICAL_ALL === '1' || Boolean(process.env.PDV_CANONICAL_TENANTS);
const canonicalSchemaOmit = process.env.PDV_CANONICAL_CONFIG_QA === '1' || canonicalActivationConfigured
  ? {}
  : {
    produto: { prepararEmPedidoSeparado: true },
    comanda: { sessaoCaixaRealizacaoId: true },
  } as const;
const legacySchemaOmit = {
  ...canonicalSchemaOmit,
  produto: {
    ...('produto' in canonicalSchemaOmit ? canonicalSchemaOmit.produto : {}),
    // The category column is additive. Keep old-schema SELECTs compatible
    // whenever the canonical category catalog is switched off.
    ...(process.env.PDV_GAMIFIED_CATEGORY_CATALOG !== '1' && !canonicalActivationConfigured ? { categoriaPdvId: true } : {}),
  },
};
/** Traduz a URL do Prisma (connection_limit, pool_timeout…) para o pool do `pg`. */
export function pgPoolConfigFromUrl(url: string): pg.PoolConfig {
  const parsed = new URL(url);
  const limit = Number(parsed.searchParams.get('connection_limit') ?? 30);
  const poolTimeout = Number(parsed.searchParams.get('pool_timeout') ?? 30);
  for (const key of ['connection_limit', 'pool_timeout', 'connect_timeout', 'socket_timeout', 'schema', 'pgbouncer', 'statement_cache_size']) {
    parsed.searchParams.delete(key);
  }
  return {
    connectionString: parsed.toString(),
    max: Number.isFinite(limit) && limit > 0 ? limit : 30,
    // pool_timeout do Prisma = espera por conexão livre; o pg chama de connectionTimeoutMillis.
    connectionTimeoutMillis: (Number.isFinite(poolTimeout) && poolTimeout > 0 ? poolTimeout : 30) * 1000,
  };
}

function currentScope(): ActionScope | undefined {
  return getTelemetryContext()?.action;
}

/**
 * TAP-209 (P0-2): com PRISMA_SQL_CAPTURE=driver o app usa o client sem Rust
 * (`.prisma-capture/client`, gerador `capture` do schema) sobre um pool `pg`
 * que grava cada comando na ação da requisição. O evento `query` do engine Rust
 * perde o contexto (0/100 no critério 5); este caminho fez 100/100.
 */
function createCaptureClient(url: string): PrismaClient {
  const require = createRequire(import.meta.url);
  const { PrismaClient: CaptureClient } = require('.prisma-capture/client') as { PrismaClient: typeof PrismaClient };
  const pool = createCapturingPool<ActionScope>(pgPoolConfigFromUrl(url), {
    scope: currentScope,
    nextTx: (scope) => (scope ? (scope.txSeq += 1) : undefined),
    onExecution: recordExecution,
    onStart: noteExecutionStart,
  });
  return new CaptureClient({ adapter: new PrismaPg(pool), omit: legacySchemaOmit } as unknown as Prisma.PrismaClientOptions) as PrismaClient;
}

function createDefaultClient(): PrismaClient {
  const prismaLog: Prisma.LogDefinition[] = [{ emit: 'event', level: 'query' }];
  // Um único literal: a união de dois literais com chaves diferentes quebrava a
  // inferência do genérico de PrismaClient (TS2345 em `datasources`).
  const client = new PrismaClient({
    log: prismaLog,
    ...(databaseUrl ? { datasources: { db: { url: databaseUrl } }, omit: legacySchemaOmit } : {}),
  });
  attachPrismaQueryAudit(client);
  return client as unknown as PrismaClient;
}

const baseClient = sqlCaptureMode() === 'driver' && databaseUrl ? createCaptureClient(databaseUrl) : createDefaultClient();
export const prisma = observePrismaClient(baseClient);
export type DbClient = Prisma.TransactionClient | PrismaClient;
