import { isSensitiveKey, looksLikeSecretValue } from '../audit/redact.js';

/**
 * Fotografia de um objeto de negócio (especificação funcional, seção 3.4).
 * Guarda os atributos do objeto, não metadados técnicos. Regras:
 * ausente ≠ null; decimal e inteiros acima de 2^53 como texto; datas ISO;
 * binário como {$binary}; ciclos como {$ref}; tipos não serializáveis como
 * {$unsupported}; chave ou valor sensível vira "[REDACTED]" com o caminho em
 * redacted_paths. Nunca dispara carga preguiçosa: só lê propriedades próprias.
 */

export type ObjectSnapshot = {
  type: string;
  data: unknown;
  redacted_paths?: string[];
  truncated?: boolean;
  bytes: number;
};

export type SnapshotLimits = { maxBytes: number; maxDepth: number; maxArray: number; maxString: number };

export const DEFAULT_SNAPSHOT_LIMITS: SnapshotLimits = { maxBytes: 16_384, maxDepth: 8, maxArray: 50, maxString: 2_000 };

const REDACTED = '[REDACTED]';

function isDecimalLike(value: object): boolean {
  const ctor = (value as { constructor?: { name?: string } }).constructor?.name;
  return ctor === 'Decimal' || (typeof (value as { toFixed?: unknown }).toFixed === 'function'
    && 'd' in value && 'e' in value && 's' in value);
}

export function typeName(value: unknown): string {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  if (typeof value !== 'object') return typeof value;
  const ctor = (value as { constructor?: { name?: string } }).constructor?.name;
  return ctor && ctor !== 'Object' ? ctor : 'object';
}

function build(value: unknown, limits: SnapshotLimits): { data: unknown; redacted: string[]; truncated: boolean } {
  const redacted: string[] = [];
  let truncated = false;
  const seen = new Map<object, string>();

  const visit = (v: unknown, path: string, depth: number): unknown => {
    if (v === null) return null;
    switch (typeof v) {
      case 'string':
        if (looksLikeSecretValue(v)) { redacted.push(path || '$'); return REDACTED; }
        if (v.length > limits.maxString) { truncated = true; return v.slice(0, limits.maxString); }
        return v;
      case 'number':
        if (!Number.isFinite(v)) return String(v);
        return Number.isSafeInteger(v) || !Number.isInteger(v) ? v : String(v);
      case 'bigint':
        return v.toString();
      case 'boolean':
        return v;
      case 'undefined':
        return undefined;
      case 'function':
      case 'symbol':
        return { $unsupported: typeof v };
      default:
        break;
    }
    const obj = v as object;
    if (obj instanceof Date) return Number.isNaN(obj.getTime()) ? null : obj.toISOString();
    if (isDecimalLike(obj)) return String(obj);
    if (obj instanceof Uint8Array) return { $binary: { length: obj.byteLength } };
    const seenAt = seen.get(obj);
    if (seenAt !== undefined) return { $ref: seenAt || '$' };
    if (depth >= limits.maxDepth) { truncated = true; return { $truncated: 'max_depth' }; }
    seen.set(obj, path);
    try {
      if (Array.isArray(obj) || obj instanceof Set) {
        const items = Array.isArray(obj) ? obj : [...obj];
        if (items.length > limits.maxArray) truncated = true;
        return items.slice(0, limits.maxArray).map((item, i) => {
          const out = visit(item, `${path}[${i}]`, depth + 1);
          return out === undefined ? null : out;
        });
      }
      const entries = obj instanceof Map ? [...obj.entries()].map(([k, val]) => [String(k), val] as const) : Object.entries(obj);
      const out: Record<string, unknown> = {};
      for (const [key, val] of entries) {
        const childPath = path ? `${path}.${key}` : key;
        if (isSensitiveKey(key) && val !== null && val !== undefined) {
          redacted.push(childPath);
          out[key] = REDACTED;
          continue;
        }
        const child = visit(val, childPath, depth + 1);
        if (child !== undefined) out[key] = child;
      }
      return out;
    } finally {
      seen.delete(obj);
    }
  };

  const data = visit(value, '', 0);
  return { data, redacted, truncated };
}

/** Fotografa `value` dentro do limite de tamanho, reduzindo listas e textos se preciso. */
export function snapshotObject(value: unknown, type?: string, limits: SnapshotLimits = DEFAULT_SNAPSHOT_LIMITS): ObjectSnapshot {
  const attempts: SnapshotLimits[] = [
    limits,
    { ...limits, maxArray: Math.min(limits.maxArray, 10), maxString: Math.min(limits.maxString, 500) },
    { ...limits, maxArray: 3, maxString: 120, maxDepth: Math.min(limits.maxDepth, 4) },
  ];
  let last: ReturnType<typeof build> | undefined;
  let bytes = 0;
  for (const attempt of attempts) {
    last = build(value, attempt);
    bytes = Buffer.byteLength(JSON.stringify(last.data ?? null), 'utf8');
    if (bytes <= limits.maxBytes) {
      const truncated = last.truncated || attempt !== limits;
      return {
        type: type ?? typeName(value),
        data: last.data === undefined ? null : last.data,
        ...(last.redacted.length ? { redacted_paths: last.redacted } : {}),
        ...(truncated ? { truncated: true } : {}),
        bytes,
      };
    }
  }
  return {
    type: type ?? typeName(value),
    data: null,
    ...(last?.redacted.length ? { redacted_paths: last.redacted } : {}),
    truncated: true,
    bytes,
  };
}
