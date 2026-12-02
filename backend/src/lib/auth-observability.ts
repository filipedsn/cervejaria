import type { FastifyRequest } from 'fastify';
import { emitAuditEvent } from './audit/emit-audit-event.js';
import type { AuditEventInput } from './audit/emit-audit-event.js';
import type { JwtPayload } from '../types/auth.js';

export type AuthReasonCode =
  | 'INVALID_CREDENTIALS'
  | 'TENANT_INACTIVE'
  | 'SESSION_MISSING'
  | 'SESSION_INVALID'
  | 'SESSION_EXPIRED'
  | 'ROLE_DENIED'
  | 'TENANT_MISMATCH'
  | 'PORTAL_SESSION_INVALID';

type AuthAction =
  | 'auth.login.succeeded'
  | 'auth.login.failed'
  | 'auth.login.rejected'
  | 'auth.logout'
  | 'auth.session.rejected'
  | 'auth.authorization.denied';

type AuthUser = Pick<JwtPayload, 'papel' | 'cervejariaId'> & {
  sub?: string;
  id?: string;
  email?: string | null;
  nome?: string | null;
  cervejaria?: { slug?: string | null } | null;
};
type AuditEmitter = (input: AuditEventInput) => void;

function route(request: FastifyRequest): string {
  return request.routeOptions?.url ?? request.url.split('?')[0];
}

function authMessage(action: AuthAction, email?: string | null): string {
  if (action === 'auth.login.succeeded' && email) return `Login de ${email}`;
  if (action === 'auth.login.failed' && email) return `Erro de login para ${email}`;
  if (action === 'auth.login.rejected' && email) return `Login rejeitado para ${email}`;
  if (action === 'auth.logout' && email) return `Logout de ${email}`;
  return action;
}

export function emitAuthEvent(
  request: FastifyRequest,
  action: AuthAction,
  options: {
    reasonCode?: AuthReasonCode;
    user?: AuthUser | null;
    role?: string;
    statusCode?: number;
    emailHint?: string;
  } = {},
  emit: AuditEmitter = emitAuditEvent,
): void {
  const suppressRequestUser = Object.hasOwn(options, 'user') && options.user === null;
  const user = suppressRequestUser ? undefined : options.user ?? (request.user as AuthUser | undefined);
  const email = user?.email ?? options.emailHint ?? undefined;
  emit({
    action,
    message: authMessage(action, email),
    outcome: action.endsWith('succeeded') || action === 'auth.logout' ? 'success' : 'failure',
    actor: user
      ? {
          type: 'usuario',
          id: ('sub' in user ? user.sub : user.id) ?? undefined,
          role: user.papel,
          email: user.email ?? undefined,
          name: user.nome ?? undefined,
        }
      : (suppressRequestUser ? { type: 'anonymous' } : undefined),
    cervejariaId: suppressRequestUser ? null : user?.cervejariaId ?? undefined,
    slug: suppressRequestUser ? 'unknown' : user?.cervejaria?.slug ?? undefined,
    http: { method: request.method, route: route(request), statusCode: options.statusCode },
    metadata: { reasonCode: options.reasonCode, role: options.role ?? user?.papel, email },
  });
}

export function sessionReasonCode(error: unknown): AuthReasonCode {
  if (
    typeof error === 'object' &&
    error !== null &&
    'authReasonCode' in error &&
    (error as { authReasonCode?: unknown }).authReasonCode === 'PORTAL_SESSION_INVALID'
  ) {
    return 'PORTAL_SESSION_INVALID';
  }
  if (error instanceof Error && error.name === 'ClienteSessionValidationError') {
    return 'PORTAL_SESSION_INVALID';
  }
  const message = error instanceof Error ? error.message.toLowerCase() : '';
  if (message.includes('expirada')) return 'SESSION_EXPIRED';
  if (message.includes('ausente') || message.includes('missing')) return 'SESSION_MISSING';
  return 'SESSION_INVALID';
}
