import { createHash } from 'node:crypto';

/**
 * Impressão digital normativa de comandos SQL (especificação de observabilidade
 * funcional, Anexo E.2). Deve produzir os mesmos valores da implementação de
 * referência (`kit-conformidade/fingerprint_referencia.py`) — ver casos de ouro no teste.
 */

const MARKER_NUM = /\$\d+/y;
const MARKER_NAMED = /[:@][A-Za-z_][A-Za-z0-9_]*/y;
const NUMBER = /\d+(?:\.\d+)?/y;
const WORD = /[A-Za-z_][A-Za-z0-9_$#]*/y;

function matchAt(re: RegExp, sql: string, i: number): string | undefined {
  re.lastIndex = i;
  const m = re.exec(sql);
  return m ? m[0] : undefined;
}

function wordBoundary(sql: string, i: number): boolean {
  return i === 0 || !/[\p{L}\p{N}_]/u.test(sql[i - 1]);
}

export function normalizeSql(sql: string): string {
  const out: string[] = [];
  const n = sql.length;
  let i = 0;
  while (i < n) {
    const c = sql[i];
    if (sql.startsWith('--', i)) {
      const j = sql.indexOf('\n', i);
      i = j < 0 ? n : j;
      out.push(' ');
      continue;
    }
    if (sql.startsWith('/*', i)) {
      const j = sql.indexOf('*/', i + 2);
      i = j < 0 ? n : j + 2;
      out.push(' ');
      continue;
    }
    if (c === '\'') {
      let j = i + 1;
      while (j < n) {
        if (sql[j] === '\'') {
          if (j + 1 < n && sql[j + 1] === '\'') { j += 2; continue; }
          break;
        }
        j += 1;
      }
      i = j + 1;
      out.push('?');
      continue;
    }
    if (c === '"') {
      let j = sql.indexOf('"', i + 1);
      if (j < 0) j = n - 1;
      out.push(sql.slice(i, j + 1));
      i = j + 1;
      continue;
    }
    if (sql.startsWith('::', i)) { out.push('::'); i += 2; continue; }
    if (c === '?') { out.push('?'); i += 1; continue; }
    let m = matchAt(MARKER_NUM, sql, i);
    if (m) { out.push('?'); i += m.length; continue; }
    m = matchAt(MARKER_NAMED, sql, i);
    if (m && wordBoundary(sql, i)) { out.push('?'); i += m.length; continue; }
    m = matchAt(NUMBER, sql, i);
    if (m && wordBoundary(sql, i)) { out.push('?'); i += m.length; continue; }
    m = matchAt(WORD, sql, i);
    if (m) { out.push(m.toLowerCase()); i += m.length; continue; }
    out.push(c);
    i += 1;
  }
  return out.join('')
    .replace(/\s+/g, ' ').trim()
    .replace(/\s*,\s*/g, ', ')
    .replace(/\(\s*/g, '(')
    .replace(/\s*\)/g, ')')
    .replace(/\bin \(\?(?:, \?)+\)/g, 'in (?)');
}

export function sqlFingerprint(sql: string): string {
  return createHash('sha256').update(normalizeSql(sql), 'utf8').digest('hex').slice(0, 16);
}

const OPERATION = /^\s*(?:WITH\b[\s\S]*?\)\s*)?(SELECT|INSERT|UPDATE|DELETE|MERGE|BEGIN|COMMIT|ROLLBACK|SAVEPOINT|RELEASE|SET|SHOW|CALL|EXPLAIN)\b/i;

export function sqlOperation(sql: string): string {
  return OPERATION.exec(sql)?.[1]?.toUpperCase() ?? 'OTHER';
}

const TABLE_REF = /\b(?:FROM|JOIN|INTO|UPDATE)\s+((?:"(?:[^"]|"")+"|[A-Za-z_][\w$]*)(?:\s*\.\s*(?:"(?:[^"]|"")+"|[A-Za-z_][\w$]*))?)/gi;

/** Tabelas citadas (schema.tabela, sem aspas), em ordem de primeira aparição. */
export function sqlTables(sql: string): string[] {
  const tables: string[] = [];
  for (const m of sql.matchAll(TABLE_REF)) {
    const name = m[1].replace(/"((?:[^"]|"")+)"/g, (_, inner: string) => inner.replace(/""/g, '"')).replace(/\s+/g, '');
    if (!tables.includes(name)) tables.push(name);
  }
  return tables;
}
