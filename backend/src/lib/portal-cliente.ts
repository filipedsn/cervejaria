import type { Prisma } from '@prisma/client';
import { prisma } from './prisma.js';
import { formatPersonName } from './person-name.js';
import { normalizePhone } from './phone.js';

export type PortalClienteLookupResult =
  | { encontrado: true; nome: string }
  | { encontrado: false };

export const CLIENTE_PORTAL_INATIVO_MESSAGE = 'Não foi possível abrir ou enviar pedidos por este portal. Procure a equipe do ponto de venda.';

export class ClientePortalInativoError extends Error {
  constructor() {
    super(CLIENTE_PORTAL_INATIVO_MESSAGE);
    this.name = 'ClientePortalInativoError';
  }
}

/** Canonical PDV registration runs inside the opening transaction and never reactivates an existing client. */
export async function registerClientePortalPdv(
  tx: Prisma.TransactionClient,
  params: { cervejariaId: string; nome: string; telefone: string },
) {
  const lockKey = `${params.cervejariaId}:${params.telefone}`;
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))`;

  const locked = await tx.$queryRaw<Array<{ id: string; ativo: boolean }>>`
    SELECT "id", "ativo" FROM "Cliente"
    WHERE "cervejariaId" = ${params.cervejariaId} AND "telefone" = ${params.telefone}
    FOR UPDATE
  `;
  const existing = locked[0];
  if (existing && !existing.ativo) throw new ClientePortalInativoError();

  const nome = formatPersonName(params.nome);

  if (existing) {
    return tx.cliente.update({
      where: { id: existing.id },
      data: { nome, optInMarketing: false },
    });
  }

  return tx.cliente.create({
    data: {
      nome,
      telefone: params.telefone,
      optInMarketing: false,
      cadastradoVia: 'AUTO_ATENDIMENTO',
      cervejariaId: params.cervejariaId,
    },
  });
}

export async function lookupClientePortalPorTelefone(
  cervejariaId: string,
  telefone: string,
): Promise<PortalClienteLookupResult> {
  const normalized = normalizePhone(telefone);
  if (!normalized) return { encontrado: false };

  const cliente = await prisma.cliente.findFirst({
    where: {
      cervejariaId,
      telefone: normalized,
      ativo: true,
      isSistema: false,
    },
    select: { nome: true },
  });

  if (!cliente) return { encontrado: false };
  return { encontrado: true, nome: cliente.nome };
}

export async function findOpenEventoForTrailer(cervejariaId: string, trailerId: string) {
  return prisma.evento.findFirst({
    where: {
      cervejariaId,
      trailerId,
      status: 'ABERTO',
      data: { not: null },
    },
    orderBy: { createdAt: 'desc' },
    select: {
      id: true,
      nome: true,
      local: true,
      data: true,
      horaInicio: true,
      horaFim: true,
      trailerId: true,
      cervejariaId: true,
      portalGeneration: true,
    },
  });
}
