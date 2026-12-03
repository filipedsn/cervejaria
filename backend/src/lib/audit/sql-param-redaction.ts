import { isSensitiveKey, looksLikeSecretValue, redactObject } from './redact.js';

/**
 * Mascaramento de comandos SQL por coluna (TAP-209, P0-1).
 *
 * Os parâmetros do evento `query` do Prisma são uma lista posicional, sem nome:
 * `redactObject` (que decide pela chave) não os protege. Aqui cada `$n` é ligado
 * à coluna em que é usado (INSERT, SET, WHERE, IN) e a política de nome sensível
 * de `redact.ts` é aplicada à coluna. Fail-closed: se o comando cita uma coluna
 * sensível e algum `$n` não pôde ser ligado a uma coluna, esse valor também sai.
 */

export const REDACTED = '[REDACTED]';
export const REDACTED_LITERAL = '/* redacted */';

const IDENT = String.raw`"((?:[^"]|"")+)"`;
const OP = String.raw`(?:=|<>|!=|<=|>=|<|>|(?:NOT\s+)?I?LIKE)`;
const PLACEHOLDER = String.raw`(?:CAST\s*\(\s*)?\$(\d+)`;
const LITERAL = String.raw`'(?:[^']|'')*'`;

function unquote(ident: string): string {
  return ident.replace(/""/g, '"');
}

/** Divide no nível zero (fora de parênteses e de aspas). */
function splitTopLevel(text: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let quote: string | null = null;
  let start = 0;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quote) {
      if (ch === quote) {
        if (text[i + 1] === quote) i += 1;
        else quote = null;
      }
      continue;
    }
    if (ch === '\'' || ch === '"') quote = ch;
    else if (ch === '(') depth += 1;
    else if (ch === ')') depth -= 1;
    else if (ch === ',' && depth === 0) {
      parts.push(text.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(text.slice(start));
  return parts;
}

/** Lê um grupo `( … )` balanceado a partir de `open` (índice do parêntese). */
function readGroup(text: string, open: number): { inner: string; end: number } | null {
  let depth = 0;
  let quote: string | null = null;
  for (let i = open; i < text.length; i += 1) {
    const ch = text[i];
    if (quote) {
      if (ch === quote) {
        if (text[i + 1] === quote) i += 1;
        else quote = null;
      }
      continue;
    }
    if (ch === '\'' || ch === '"') quote = ch;
    else if (ch === '(') depth += 1;
    else if (ch === ')') {
      depth -= 1;
      if (depth === 0) return { inner: text.slice(open + 1, i), end: i + 1 };
    }
  }
  return null;
}

type InsertTuples = { columns: string[]; tuples: Array<{ start: number; elements: string[] }> };

function parseInsert(sql: string): InsertTuples | null {
  const head = new RegExp(String.raw`INSERT\s+INTO\s+(?:${IDENT}\s*\.\s*)?${IDENT}\s*\(`, 'i').exec(sql);
  if (!head) return null;
  const colsGroup = readGroup(sql, head.index + head[0].length - 1);
  if (!colsGroup) return null;
  const columns = splitTopLevel(colsGroup.inner).map((c) => unquote(c.trim().replace(/^"|"$/g, '')));
  const values = /^\s*VALUES\s*/i.exec(sql.slice(colsGroup.end));
  if (!values) return { columns, tuples: [] };
  const tuples: InsertTuples['tuples'] = [];
  let pos = colsGroup.end + values[0].length;
  while (pos < sql.length && sql[pos] === '(') {
    const group = readGroup(sql, pos);
    if (!group) break;
    tuples.push({ start: pos + 1, elements: splitTopLevel(group.inner) });
    pos = group.end;
    const sep = /^\s*,\s*/.exec(sql.slice(pos));
    if (!sep) break;
    pos += sep[0].length;
  }
  return { columns, tuples };
}

/** Mapa posição do parâmetro (1-based) → coluna onde é usado. */
export function columnsForPlaceholders(sql: string): Map<number, string> {
  const map = new Map<number, string>();
  const bind = (n: string, column: string) => {
    const idx = Number(n);
    if (!map.has(idx)) map.set(idx, column);
  };

  const insert = parseInsert(sql);
  if (insert) {
    for (const tuple of insert.tuples) {
      tuple.elements.forEach((element, i) => {
        const column = insert.columns[i];
        if (!column) return;
        for (const m of element.matchAll(/\$(\d+)/g)) bind(m[1], column);
      });
    }
  }

  for (const m of sql.matchAll(new RegExp(`${IDENT}\\s*${OP}\\s*${PLACEHOLDER}`, 'gi'))) bind(m[2], unquote(m[1]));
  for (const m of sql.matchAll(new RegExp(`\\$(\\d+)(?:::[\\w"]+)?\\s*${OP}\\s*(?:${IDENT}\\s*\\.\\s*)*${IDENT}`, 'gi'))) {
    bind(m[1], unquote(m[m.length - 1]));
  }
  for (const m of sql.matchAll(new RegExp(`${IDENT}\\s+(?:NOT\\s+)?IN\\s*\\(([^)]*)\\)`, 'gi'))) {
    for (const p of m[2].matchAll(/\$(\d+)/g)) bind(p[1], unquote(m[1]));
  }
  for (const m of sql.matchAll(/\b(LIMIT|OFFSET)\s+\$(\d+)/gi)) bind(m[2], m[1].toUpperCase());
  return map;
}

function mentionsSensitiveIdentifier(sql: string): boolean {
  for (const m of sql.matchAll(new RegExp(IDENT, 'g'))) {
    if (isSensitiveKey(unquote(m[1]))) return true;
  }
  return false;
}

function redactValue(value: unknown): unknown {
  if (typeof value === 'string') {
    if (looksLikeSecretValue(value)) return REDACTED;
    const trimmed = value.trim();
    if ((trimmed.startsWith('{') && trimmed.endsWith('}')) || (trimmed.startsWith('[') && trimmed.endsWith(']'))) {
      try {
        return JSON.stringify(redactObject(JSON.parse(trimmed)));
      } catch {
        return redactObject(value);
      }
    }
  }
  return redactObject(value);
}

export type RedactedSqlParams = {
  values: unknown[];
  /** Posições (1-based) mascaradas por coluna sensível ou por fail-closed. */
  redactedPositions: number[];
};

export function redactSqlParams(sql: string, params: unknown[]): RedactedSqlParams {
  const columns = columnsForPlaceholders(sql);
  const failClosed = mentionsSensitiveIdentifier(sql);
  const redactedPositions: number[] = [];
  const values = params.map((value, i) => {
    const position = i + 1;
    const column = columns.get(position);
    if ((column && isSensitiveKey(column)) || (!column && failClosed)) {
      redactedPositions.push(position);
      return REDACTED;
    }
    return redactValue(value);
  });
  return { values, redactedPositions };
}

export type RedactedSqlText = { text: string; literalsRedacted: boolean };

/** K17: literal embutido no texto do comando, em coluna sensível. */
export function redactSqlLiterals(sql: string): RedactedSqlText {
  let literalsRedacted = false;
  const mark = () => {
    literalsRedacted = true;
    return REDACTED_LITERAL;
  };

  let text = sql;
  const insert = parseInsert(text);
  if (insert) {
    // De trás para frente para não deslocar os índices dos elementos anteriores.
    for (const tuple of [...insert.tuples].reverse()) {
      let offset = tuple.start;
      const spans = tuple.elements.map((element) => {
        const span = { start: offset, element };
        offset += element.length + 1;
        return span;
      });
      for (let i = spans.length - 1; i >= 0; i -= 1) {
        const column = insert.columns[i];
        if (!column || !isSensitiveKey(column)) continue;
        const { start, element } = spans[i];
        const replaced = element.replace(new RegExp(LITERAL, 'g'), mark);
        text = text.slice(0, start) + replaced + text.slice(start + element.length);
      }
    }
  }

  text = text.replace(new RegExp(`${IDENT}(\\s*${OP}\\s*)(${LITERAL})`, 'gi'), (whole, ident: string, op: string) => (
    isSensitiveKey(unquote(ident)) ? `"${ident}"${op}${mark()}` : whole
  ));
  text = text.replace(new RegExp(`${IDENT}(\\s+(?:NOT\\s+)?IN\\s*\\()([^)]*)\\)`, 'gi'), (whole, ident: string, open: string, list: string) => (
    isSensitiveKey(unquote(ident)) ? `"${ident}"${open}${list.replace(new RegExp(LITERAL, 'g'), mark)})` : whole
  ));
  return { text, literalsRedacted };
}
