import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { prisma } from '../prisma.js';
import type { Prisma } from '@prisma/client';
import { getAuthUser, type JwtPayload } from '../../types/auth.js';

export const PERMISSOES_OPERACAO = [
  'cash.open',
  'cash.close',
  'cash.values.read',
  'cash.movement.write',
  'payment.receive',
  'debt.receive',
  'command.close',
  'discount.apply',
  'command.item.cancel',
  'command.item.cancel.delivered',
  'command.cancel',
  'kitchen.cancel',
  'sale.refund',
  'dashboard.read',
  'event.dashboard.read',
  'reports.read',
  'command.operate',
  'command.read',
  'kitchen.read',
  'kitchen.operate',
  'bar.read',
  'bar.operate',
  'bar.cancel',
  'inventory.read',
  'inventory.adjust',
  'catalog.manage',
  'catalog.shift.manage',
  'clients.manage',
  'taps.operate',
  'agenda.manage',
  'event.menu.manage',
] as const;

export type PermissaoOperacao = (typeof PERMISSOES_OPERACAO)[number];

export const permissoesOperacaoSchema = z.array(z.enum(PERMISSOES_OPERACAO)).max(PERMISSOES_OPERACAO.length);

function negar(app: FastifyInstance, message = 'Você não tem permissão para esta ação'): never {
  throw app.httpErrors.forbidden(message);
}

/**
 * Autoridade operacional. Sempre consulta o papel e a lista persistidos e nega
 * por padrão (TAP-216): não depende de flag de ambiente nem do formato da
 * DATABASE_URL. DONO da própria empresa recebe tudo; ATENDENTE só o que estiver
 * na sua lista; quem não tem empresa (ADMIN da plataforma) não recebe nada.
 */
export async function usuarioPode(
  user: JwtPayload,
  permissao: PermissaoOperacao,
  db: Pick<Prisma.TransactionClient, 'usuario'> | typeof prisma = prisma,
): Promise<boolean> {
  if (!user.cervejariaId) return false;
  const persisted = await db.usuario.findUnique({
    where: { id: user.sub },
    select: { papel: true, cervejariaId: true, permissoesOperacao: true },
  });
  if (!persisted || persisted.cervejariaId !== user.cervejariaId) return false;
  if (persisted.papel === 'DONO') return true;
  return persisted.permissoesOperacao.includes(permissao);
}

/** Delivered-item removal requires both the ordinary cancellation permission and its explicit grant. */
export async function usuarioPodeCancelarItemEntregue(user: JwtPayload, db: Pick<Prisma.TransactionClient, 'usuario'> | typeof prisma = prisma) {
  return (await usuarioPode(user, 'command.item.cancel', db))
    && (await usuarioPode(user, 'command.item.cancel.delivered', db));
}

export function requirePermissao(
  app: FastifyInstance,
  permissao: PermissaoOperacao | PermissaoOperacao[] | ((request: FastifyRequest) => PermissaoOperacao | PermissaoOperacao[]),
  db: Pick<Prisma.TransactionClient, 'usuario'> | typeof prisma = prisma,
) {
  return async (request: FastifyRequest) => {
    const user = getAuthUser(request);
    const required = typeof permissao === 'function' ? permissao(request) : permissao;
    const permissions = Array.isArray(required) ? required : [required];
    for (const permission of permissions) {
      if (!(await usuarioPode(user, permission, db))) negar(app);
    }
  };
}

/**
 * Nome histórico: antes caía em "só o dono" quando as permissões individuais
 * estavam desligadas. Desde o TAP-216 elas estão sempre ligadas, e o DONO já
 * recebe todas as chaves em `usuarioPode`.
 */
export function requirePermissaoOuDono(app: FastifyInstance, permissao: PermissaoOperacao) {
  return requirePermissao(app, permissao);
}

export function requireDonoAtual(app: FastifyInstance) {
  return async (request: FastifyRequest) => {
    const user = getAuthUser(request);
    if (!user.cervejariaId) negar(app, 'Acesso restrito ao proprietário');
    const persisted = await prisma.usuario.findUnique({
      where: { id: user.sub },
      select: { papel: true, cervejariaId: true },
    });
    if (persisted?.papel !== 'DONO' || persisted.cervejariaId !== user.cervejariaId) {
      negar(app, 'Acesso restrito ao proprietário da empresa');
    }
  };
}

export function requireFechamentoComanda(app: FastifyInstance) {
  return requirePermissao(app, (request) => {
    const body = request.body as { deixarPendente?: boolean; pagamentos?: unknown[] } | null;
    const permissions: PermissaoOperacao[] = ['command.close'];
    if (!body?.deixarPendente && (body?.pagamentos?.length ?? 0) > 0) permissions.push('payment.receive');
    return permissions;
  });
}

/** Reductions use the cancellation authority; increases and no-op edits use the launch authority. */
export function requirePermissaoQuantidadeItem(app: FastifyInstance) {
  return async (request: FastifyRequest) => {
    const user = getAuthUser(request);
    if (!user.cervejariaId) negar(app);
    const { comandaId, itemId } = request.params as { comandaId: string; itemId: string };
    const body = request.body as { quantidade?: number } | null;
    const item = await prisma.itemComanda.findFirst({
      where: { id: itemId, comandaId },
      select: { quantidade: true },
    });
    const required: PermissaoOperacao = item && typeof body?.quantidade === 'number' && body.quantidade < item.quantidade
      ? 'command.item.cancel'
      : 'command.operate';
    if (!(await usuarioPode(user, required))) negar(app);
  };
}

export function requireFechamentoGrupo(app: FastifyInstance) {
  return requirePermissao(app, (request) => {
    const body = request.body as { pagamentos?: unknown[] } | null;
    return (body?.pagamentos?.length ?? 0) > 0
      ? ['command.close', 'payment.receive']
      : ['command.close'];
  });
}

/** The turno price is an operational concession; editing the global template remains catalogue administration. */
export function requirePermissaoPrecoCardapioTurno(app: FastifyInstance) {
  return requirePermissao(app, (request) => {
    const body = request.body as { escopo?: 'TURNO' | 'TEMPLATE' } | null;
    return body?.escopo === 'TEMPLATE' ? 'catalog.manage' : 'catalog.shift.manage';
  });
}
