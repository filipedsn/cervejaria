import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { getTenantUser } from '../types/auth.js';

/**
 * Só leitura: o painel do caixa ainda lista os trailers ativos. As mutações de
 * trailer pertenciam ao modelo por evento e saíram no TAP-220.
 */
export async function trailersRoutes(app: FastifyInstance) {
  app.addHook('preHandler', app.authenticate);

  app.get('/', async (request) => {
    const user = getTenantUser(app, request);
    const query = z
      .object({
        ativo: z.enum(['true', 'false']).optional(),
      })
      .parse(request.query);

    return prisma.trailer.findMany({
      where: {
        cervejariaId: user.cervejariaId,
        ...(query.ativo !== undefined ? { ativo: query.ativo === 'true' } : {}),
      },
      orderBy: [{ ativo: 'desc' }, { nome: 'asc' }],
    });
  });
}
