import type { FastifyInstance } from 'fastify';
import { prisma } from '../lib/prisma.js';
import { getTenantUser } from '../types/auth.js';
import { buildRelatorioEventoCsv } from '../lib/relatorio-evento-csv.js';
import { requirePermissaoOuDono } from '../lib/operacao/permissoes.js';

/** Leitura histórica: o CSV de um evento encerrado, baixado pela tela de resumo (TAP-218). */
export async function relatoriosRoutes(app: FastifyInstance) {
  app.addHook('preHandler', app.authenticate);
  app.addHook('preHandler', requirePermissaoOuDono(app, 'reports.read'));

  app.get('/evento/:eventoId/csv', async (request, reply) => {
    const user = getTenantUser(app, request);
    const { eventoId } = request.params as { eventoId: string };

    const evento = await prisma.evento.findFirst({
      where: { id: eventoId, cervejariaId: user.cervejariaId },
    });
    if (!evento) return reply.status(404).send({ error: 'Evento não encontrado' });

    const comandas = await prisma.comanda.findMany({
      where: { eventoId, status: 'FECHADA' },
      include: {
        cliente: true,
        itens: { include: { produto: true } },
        pagamentos: true,
        contaReceber: { select: { valorOriginal: true } },
      },
      orderBy: { updatedAt: 'asc' },
    });

    reply.header('Content-Type', 'text/csv; charset=utf-8');
    reply.header('Content-Disposition', `attachment; filename="relatorio-${evento.id}.csv"`);
    return buildRelatorioEventoCsv(comandas);
  });
}
