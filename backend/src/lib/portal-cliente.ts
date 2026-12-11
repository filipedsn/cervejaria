import type { Prisma } from '@prisma/client';
import { prisma } from './prisma.js';
import { formatPersonName } from './person-name.js';
import { normalizePhone } from './phone.js';

/**
 * TAP-212: a consulta pública por telefone só diz se o telefone já tem cadastro. Ela não devolve o nome:
 * quem sabe o telefone de alguém não pode descobrir quem é a pessoa.
 */
export type PortalClienteLookupResult = { encontrado: boolean };

export const CLIENTE_PORTAL_INATIVO_MESSAGE = 'Não foi possível abrir ou enviar pedidos por este portal. Procure a equipe do ponto de venda.';

export class ClientePortalInativoError extends Error {
  constructor() {
    super(CLIENTE_PORTAL_INATIVO_MESSAGE);
    this.name = 'ClientePortalInativoError';
  }
}

export const CLIENTE_PORTAL_NOME_OBRIGATORIO_MESSAGE = 'Informe seu nome para abrir a comanda.';

export class ClientePortalNomeObrigatorioError extends Error {
  constructor() {
    super(CLIENTE_PORTAL_NOME_OBRIGATORIO_MESSAGE);
    this.name = 'ClientePortalNomeObrigatorioError';
  }
}

/**
 * Canonical PDV registration runs inside the opening transaction and never reactivates an existing client.
 * TAP-212: o portal é público, então ele nunca altera um cadastro que já existe (nome e consentimento de
 * marketing ficam como a equipe ou o próprio cliente deixaram). O nome digitado só vale para cadastro novo.
 */
export async function registerClientePortalPdv(
  tx: Prisma.TransactionClient,
  params: { cervejariaId: string; nome?: string | null; telefone: string },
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

  if (existing) {
    return tx.cliente.findUniqueOrThrow({ where: { id: existing.id } });
  }

  const nome = params.nome ? formatPersonName(params.nome) : '';
  if (nome.trim().length < 2) throw new ClientePortalNomeObrigatorioError();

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
  db: Pick<typeof prisma, 'cliente'> = prisma,
): Promise<PortalClienteLookupResult> {
  const normalized = normalizePhone(telefone);
  if (!normalized) return { encontrado: false };

  const cliente = await db.cliente.findFirst({
    where: {
      cervejariaId,
      telefone: normalized,
      ativo: true,
      isSistema: false,
    },
    select: { id: true },
  });

  return { encontrado: Boolean(cliente) };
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
