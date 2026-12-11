import { Prisma } from '@prisma/client';

type PrismaErrorName =
  | 'PrismaClientKnownRequestError'
  | 'PrismaClientUnknownRequestError'
  | 'PrismaClientInitializationError'
  | 'PrismaClientRustPanicError'
  | 'PrismaClientValidationError';

/**
 * Erro do Prisma por classe OU por nome. Com PRISMA_SQL_CAPTURE=driver (TAP-209)
 * o client sem Rust usa outro runtime, e `instanceof Prisma.X` do client padrão
 * falha; o nome e `clientVersion` identificam o mesmo erro nos dois runtimes.
 */
export function isPrismaError(err: unknown, name: PrismaErrorName): boolean {
  const ctor = (Prisma as unknown as Record<string, unknown>)[name];
  if (typeof ctor === 'function' && err instanceof (ctor as new (...args: never[]) => unknown)) return true;
  const e = err as { name?: unknown; clientVersion?: unknown } | null;
  return Boolean(e) && typeof e === 'object' && e!.name === name && typeof e!.clientVersion === 'string';
}

export function isUniqueViolation(err: unknown): boolean {
  return isPrismaError(err, 'PrismaClientKnownRequestError') && (err as { code?: unknown }).code === 'P2002';
}

/** FK violada: o banco recusou apagar um registro que ainda tem histórico ligado (onDelete: Restrict). */
export function isForeignKeyViolation(err: unknown): boolean {
  return isPrismaError(err, 'PrismaClientKnownRequestError') && (err as { code?: unknown }).code === 'P2003';
}
