import type { FastifyInstance, FastifyRequest } from 'fastify';
// Sessão do portal de evento (cookie `cliente_token`). O portal saiu no TAP-220:
// nenhuma rota emite mais o cookie. Fica só a validação usada pela auditoria para
// atribuir eventos de páginas antigas; ela recusa qualquer sessão sem evento aberto.
import { prisma } from './prisma.js';
import { findOpenEventoForTrailer } from './portal-cliente.js';
import {
  CLIENTE_COOKIE_NAME,
  isClienteSessionPayload,
  type ClienteSessionPayload,
} from '../types/cliente-session.js';

export type ClienteSessionFailureReason =
  | 'evento_invalido'
  | 'empresa_inativa'
  | 'evento_fechado'
  | 'portal_generation_invalida'
  | 'contexto_portal_invalido'
  | 'comanda_invalida';

/** Erro de sessão categorizado para logs internos; a resposta externa continua genérica. */
export class ClienteSessionValidationError extends Error {
  constructor(
    readonly reason: ClienteSessionFailureReason,
    message: string,
  ) {
    super(message);
    this.name = 'ClienteSessionValidationError';
  }
}

export async function verifyClienteSession(
  app: FastifyInstance,
  request: FastifyRequest,
): Promise<ClienteSessionPayload> {
  const token = request.cookies[CLIENTE_COOKIE_NAME];
  if (!token) {
    throw app.httpErrors.unauthorized('Sessão expirada. Identifique-se novamente.');
  }

  let decoded: unknown;
  try {
    decoded = await app.jwt.verify(token);
  } catch {
    throw app.httpErrors.unauthorized('Sessão inválida. Identifique-se novamente.');
  }

  if (!isClienteSessionPayload(decoded)) {
    throw app.httpErrors.unauthorized('Sessão inválida.');
  }

  try {
    return await validateClienteSession(decoded);
  } catch (error) {
    if (error instanceof ClienteSessionValidationError) {
      const rejection = app.httpErrors.unauthorized(error.message) as Error & {
        authReasonCode?: string;
      };
      rejection.authReasonCode = 'PORTAL_SESSION_INVALID';
      throw rejection;
    }
    throw error;
  }
}

/**
 * Fonte única de verdade da sessão do portal para HTTP e Socket.IO.
 * Os campos do JWT são apenas uma alegação assinada: o estado atual vem do banco.
 */
export async function validateClienteSession(
  session: ClienteSessionPayload,
): Promise<ClienteSessionPayload> {

  const evento = await prisma.evento.findFirst({
    where: { id: session.eventoId, cervejariaId: session.cervejariaId },
    select: {
      id: true,
      status: true,
      trailerId: true,
      portalGeneration: true,
      cervejaria: { select: { ativo: true } },
    },
  });

  if (!evento) {
    throw new ClienteSessionValidationError(
      'evento_invalido',
      'Sessão encerrada. Escaneie o QR Code novamente.',
    );
  }

  if (!evento.cervejaria.ativo) {
    throw new ClienteSessionValidationError(
      'empresa_inativa',
      'Sessão encerrada. Escaneie o QR Code novamente.',
    );
  }

  if (evento.status !== 'ABERTO') {
    throw new ClienteSessionValidationError(
      'evento_fechado',
      'Sessão encerrada. Escaneie o QR Code novamente.',
    );
  }

  if (evento.portalGeneration !== session.portalGeneration) {
    throw new ClienteSessionValidationError(
      'portal_generation_invalida',
      'Sessão encerrada. Escaneie o QR Code novamente.',
    );
  }

  const openEvento = await findOpenEventoForTrailer(session.cervejariaId, session.trailerId);
  if (!openEvento || openEvento.id !== session.eventoId) {
    throw new ClienteSessionValidationError(
      'contexto_portal_invalido',
      'Sessão encerrada. Escaneie o QR Code novamente.',
    );
  }

  const comanda = await prisma.comanda.findFirst({
    where: {
      id: session.comandaId,
      eventoId: session.eventoId,
      clienteId: session.clienteId,
      status: 'ABERTA',
    },
    select: { id: true },
  });

  if (!comanda) {
    throw new ClienteSessionValidationError(
      'comanda_invalida',
      'Sessão encerrada. Escaneie o QR Code novamente.',
    );
  }

  return session;
}
