#!/usr/bin/env node
/**
 * TAP-201 — reconcilia métricas ES (negócio) com Postgres (comandas FECHADA).
 * Uso via reconcile-negocio-metrics.ps1 ou:
 *   node scripts/observability/reconcile-negocio-metrics.mjs --es-json path --db-url ... --slug ... --from ... --to ...
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'backend', 'package.json'));

function arg(name, fallback = null) {
  const i = process.argv.indexOf(`--${name}`);
  if (i >= 0 && process.argv[i + 1]) return process.argv[i + 1];
  return fallback;
}

const esJsonPath = arg('es-json');
const dbUrl = arg('db-url') || process.env.RECONCILE_DATABASE_URL || process.env.DATABASE_URL;
const slug = arg('slug');
const fromIso = arg('from');
const toIso = arg('to');
const thresholdPct = Number(arg('threshold-pct', '1'));
const thresholdReais = Number(arg('threshold-reais', '1'));

if (!esJsonPath || !fromIso || !toIso) {
  console.error('Uso: --es-json <path> --from <iso> --to <iso> [--db-url ...] [--slug ...]');
  process.exit(2);
}

const es = JSON.parse(readFileSync(esJsonPath, 'utf8'));
const esCentavos = Number(es.vendas_centavos || 0);
const esComandas = Number(es.comandas || 0);
const esReais = esCentavos / 100;

const out = {
  window: { from: fromIso, to: toIso, slug: slug || null },
  elasticsearch: {
    vendas_centavos: esCentavos,
    vendas_reais: esReais,
    comandas: esComandas,
  },
  postgres: null,
  delta: null,
  ok: true,
  notes: [],
};

if (!dbUrl) {
  out.notes.push('Postgres omitido (passe --db-url ou RECONCILE_DATABASE_URL). Só ES reportado.');
  console.log(JSON.stringify(out, null, 2));
  process.exit(0);
}

const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient({ datasources: { db: { url: dbUrl } } });

try {
  const rows = await prisma.$queryRawUnsafe(
    `
    SELECT
      COUNT(*)::bigint AS comandas,
      COALESCE(SUM(c.total), 0)::float8 AS vendas_reais
    FROM "Comanda" c
    LEFT JOIN "Evento" e ON c."eventoId" = e.id
    LEFT JOIN "PontoVenda" pv ON c."pontoVendaId" = pv.id
    JOIN "Cervejaria" cz ON cz.id = COALESCE(e."cervejariaId", pv."cervejariaId")
    WHERE c.status = 'FECHADA'
      AND c."fechadaEm" >= $1::timestamptz
      AND c."fechadaEm" < $2::timestamptz
      AND ($3::text IS NULL OR cz.slug = $3)
    `,
    new Date(fromIso),
    new Date(toIso),
    slug || null,
  );
  const pgComandas = Number(rows[0]?.comandas || 0);
  const pgReais = Number(rows[0]?.vendas_reais || 0);
  out.postgres = { comandas: pgComandas, vendas_reais: pgReais };

  const dReais = esReais - pgReais;
  const dComandas = esComandas - pgComandas;
  const base = Math.max(Math.abs(pgReais), 0.01);
  const pct = (Math.abs(dReais) / base) * 100;
  out.delta = {
    vendas_reais: dReais,
    vendas_pct: pct,
    comandas: dComandas,
    threshold_pct: thresholdPct,
    threshold_reais: thresholdReais,
  };

  const failMoney = Math.abs(dReais) > thresholdReais && pct > thresholdPct;
  const failCount =
    Math.abs(dComandas) > 0 && Math.abs(dComandas) / Math.max(pgComandas, 1) > thresholdPct / 100;
  out.ok = !(failMoney || failCount);
  out.notes.push(
    out.ok
      ? 'Dentro do limiar (após filtro NOT venda_avulsa no ES).'
      : 'Delta acima do limiar — investigar emissão OTel vs fechamentos no banco.',
  );
} finally {
  await prisma.$disconnect();
}

console.log(JSON.stringify(out, null, 2));
process.exit(out.ok ? 0 : 1);
