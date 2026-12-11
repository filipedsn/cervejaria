import { randomBytes } from 'node:crypto';

/** Regras do seed de desenvolvimento (TAP-211): nunca em produção, nunca fora do banco local, sem senha fixa. */

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);
export const SEED_ADMIN_PASSWORD_MIN_LENGTH = 12;

export class SeedRecusadoError extends Error {}

export function assertSeedPermitido(env: NodeJS.ProcessEnv = process.env): void {
  if (env.NODE_ENV === 'production') {
    throw new SeedRecusadoError('Seed recusado: NODE_ENV=production. O seed é só para o banco local de desenvolvimento.');
  }
  let host: string;
  try {
    host = new URL(env.DATABASE_URL ?? '').hostname;
  } catch {
    throw new SeedRecusadoError('Seed recusado: DATABASE_URL ausente ou inválida.');
  }
  if (!LOCAL_HOSTS.has(host)) {
    throw new SeedRecusadoError('Seed recusado: DATABASE_URL não aponta para um banco local.');
  }
}

export type SenhaAdminSeed = { senha: string; gerada: boolean };

/** Lê SEED_ADMIN_PASSWORD; sem ela, gera uma senha aleatória para ser mostrada uma única vez no console local. */
export function resolverSenhaAdminSeed(env: NodeJS.ProcessEnv = process.env): SenhaAdminSeed {
  const informada = env.SEED_ADMIN_PASSWORD?.trim();
  if (informada) {
    if (informada.length < SEED_ADMIN_PASSWORD_MIN_LENGTH) {
      throw new SeedRecusadoError(`Seed recusado: SEED_ADMIN_PASSWORD precisa de pelo menos ${SEED_ADMIN_PASSWORD_MIN_LENGTH} caracteres.`);
    }
    return { senha: informada, gerada: false };
  }
  return { senha: randomBytes(18).toString('base64url'), gerada: true };
}
