import type { FastifyInstance } from 'fastify';
import { getTenantUser } from '../types/auth.js';
import { requirePermissaoOuDono } from '../lib/operacao/permissoes.js';
import { buildEventoResumoExecutivo } from '../lib/evento-resumo-executivo.js';

/**
 * Leitura histórica do modelo por evento. Só o resumo executivo continua: a
 * tela `/eventos/:eventoId/resumo` ainda abre eventos encerrados (TAP-218).
 * As rotas de escrita e as demais leituras saíram no TAP-220.
 */
export async function eventosRoutes(app: FastifyInstance) {
  app.addHook('preHandler', app.requireTenant);

  app.get('/:id/resumo-executivo', { preHandler: [requirePermissaoOuDono(app, 'reports.read')] }, async (request, reply) => {
    const user = getTenantUser(app, request);
    const { id } = request.params as { id: string };

    const result = await buildEventoResumoExecutivo(id, user.cervejariaId!);
    if (!result) return reply.status(404).send({ error: 'Evento não encontrado' });
    if ('forbidden' in result) {
      return reply.status(403).send({ error: 'Resumo disponível apenas para eventos encerrados' });
    }
    return result;
  });
}
