import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma.js';
import { getTenantUser } from '../types/auth.js';
import { resolveClienteParaComanda } from '../lib/cliente-resolver.js';
import { idsDeClientesPorNome } from '../lib/cliente-busca-nome.js';
import { formatPersonName } from '../lib/person-name.js';
import { normalizePhone, formatPhoneBr } from '../lib/phone.js';
import { toNumber } from '../lib/utils.js';
import { calcularEstatisticasCliente } from '../lib/cliente-stats.js';
import { assertClientePodeExcluir, buildExclusaoMeta, getComandaCountsByClienteIds, getClienteComandaCounts } from '../lib/cliente-delete.js';
import { ClienteMergeError, mergeClientes } from '../lib/cliente-merge.js';
import { desvincularComandasCanceladasDoCliente } from '../lib/comanda-exclusao.js';
import { isForeignKeyViolation } from '../lib/prisma-errors.js';
import { ClienteAnonimizarError, anonimizarCliente, isClienteAnonimizado } from '../lib/cliente-anonimizar.js';
import { requireDonoAtual, requirePermissao } from '../lib/operacao/permissoes.js';
import { notificarComandaOperacaoAtualizada } from '../lib/operacao/cozinha.js';

const createClienteSchema = z.object({
  nome: z.string().min(1),
  telefone: z.string().min(1, 'Telefone é obrigatório'),
  email: z.string().email().optional().nullable(),
  dataNascimento: z.string().datetime().optional().nullable(),
  optInMarketing: z.boolean().optional(),
  observacoes: z.string().optional().nullable(),
});

const patchClienteSchema = z.object({
  nome: z.string().min(1).optional(),
  telefone: z.string().optional().nullable(),
  email: z.string().email().optional().nullable(),
  dataNascimento: z.string().datetime().optional().nullable(),
  optInMarketing: z.boolean().optional(),
  observacoes: z.string().optional().nullable(),
  ativo: z.boolean().optional(),
});

const listQuerySchema = z.object({
  q: z.string().optional(),
  ordenar: z.enum(['ultimaVisita', 'nome', 'totalGasto']).optional().default('ultimaVisita'),
  page: z.coerce.number().int().min(1).optional().default(1),
  limit: z.coerce.number().int().min(1).max(100).optional().default(20),
});

const historicoQuerySchema = z.object({
  page: z.coerce.number().int().min(1).optional().default(1),
  limit: z.coerce.number().int().min(1).max(50).optional().default(10),
});

const clienteInclude = {
  estatisticas: true,
} satisfies Prisma.ClienteInclude;

function serializeCliente(
  cliente: Prisma.ClienteGetPayload<{ include: typeof clienteInclude }>,
  exclusao = buildExclusaoMeta(cliente.isSistema, { abertas: 0, fechadas: 0 }),
  valorPendente = 0,
  stats = cliente.estatisticas,
) {
  return {
    ...cliente,
    telefone: cliente.telefone ? formatPhoneBr(cliente.telefone) : null,
    totalGasto: stats ? toNumber(stats.totalGasto) : 0,
    valorPendente,
    estatisticas: stats
      ? {
          ...stats,
          totalGasto: toNumber(stats.totalGasto),
        }
      : null,
    podeExcluir: exclusao.podeExcluir,
    motivoExclusao: exclusao.motivoExclusao,
    comandasAbertas: exclusao.comandasAbertas,
    comandasFechadas: exclusao.comandasFechadas,
    anonimizado: isClienteAnonimizado(cliente),
  };
}

async function getSaldosPendentesPorCliente(clienteIds: string[]) {
  const saldos = new Map<string, number>();
  if (clienteIds.length === 0) return saldos;

  const contas = await prisma.contaReceber.findMany({
    where: { clienteId: { in: clienteIds } },
    select: {
      clienteId: true,
      valorOriginal: true,
      pagamentos: { select: { valor: true } },
    },
  });
  for (const conta of contas) {
    const recebido = conta.pagamentos.reduce((soma, pagamento) => soma + toNumber(pagamento.valor), 0);
    const saldo = Math.max(0, Math.round((toNumber(conta.valorOriginal) - recebido) * 100) / 100);
    saldos.set(conta.clienteId, (saldos.get(conta.clienteId) ?? 0) + saldo);
  }
  return saldos;
}

async function serializeClienteWithExclusao(
  cliente: Prisma.ClienteGetPayload<{ include: typeof clienteInclude }>,
) {
  const [counts, saldos, stats] = await Promise.all([
    getClienteComandaCounts(cliente.id),
    getSaldosPendentesPorCliente([cliente.id]),
    getLiveStatsByClienteIds(cliente.cervejariaId, [cliente.id]),
  ]);
  return serializeCliente(cliente, buildExclusaoMeta(cliente.isSistema, counts), saldos.get(cliente.id) ?? 0, stats.get(cliente.id) ?? null);
}

async function getLiveStatsByClienteIds(cervejariaId: string, clienteIds: string[]) {
  const byCliente = new Map<string, Array<{ total: unknown; fechadaEm: Date | null; updatedAt: Date; pagamentos: Array<{ valor: unknown }>; itens: Array<{ volumeMl: number; quantidade: number; canceladoEm: Date | null; cancelamentoPendenteEm: Date | null; produto: { tipo: string; formato: string | null } | null }> }>>();
  if (clienteIds.length === 0) return new Map();
  const comandas = await prisma.comanda.findMany({
    where: { clienteId: { in: clienteIds }, cliente: { is: { cervejariaId, isSistema: false } }, status: 'FECHADA', tipo: { not: 'AVULSA' } },
    select: { clienteId: true, total: true, fechadaEm: true, updatedAt: true, pagamentos: { select: { valor: true } }, itens: { select: { volumeMl: true, quantidade: true, canceladoEm: true, cancelamentoPendenteEm: true, produto: { select: { tipo: true, formato: true } } } } },
  });
  for (const comanda of comandas) if (comanda.clienteId) byCliente.set(comanda.clienteId, [...(byCliente.get(comanda.clienteId) ?? []), comanda]);
  return new Map(clienteIds.map((id) => [id, calcularEstatisticasCliente(byCliente.get(id) ?? [])]));
}

function orderByFromSort(ordenar: string): Prisma.ClienteOrderByWithRelationInput[] {
  switch (ordenar) {
    case 'nome':
      return [{ nome: 'asc' }];
    case 'totalGasto':
      return [{ estatisticas: { totalGasto: 'desc' } }, { nome: 'asc' }];
    case 'ultimaVisita':
    default:
      return [{ estatisticas: { ultimaVisitaEm: 'desc' } }, { nome: 'asc' }];
  }
}

export async function clientesRoutes(app: FastifyInstance) {
  app.addHook('preHandler', app.authenticate);

  app.get('/', { preHandler: [requirePermissao(app, 'clients.manage')] }, async (request) => {
    const user = getTenantUser(app, request);
    const { q, ordenar, page, limit } = listQuerySchema.parse(request.query);
    const skip = (page - 1) * limit;
    const idsPorNome = q ? await idsDeClientesPorNome(user.cervejariaId!, q) : [];

    const where: Prisma.ClienteWhereInput = {
      cervejariaId: user.cervejariaId,
      ativo: true,
      isSistema: false,
      ...(q
        ? {
            OR: [
              { id: { in: idsPorNome } },
              { telefone: { contains: normalizePhone(q) ?? q } },
              { email: { contains: q, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const [items, total] = await Promise.all([
      prisma.cliente.findMany({
        where,
        include: clienteInclude,
        orderBy: orderByFromSort(ordenar),
        skip,
        take: limit,
      }),
      prisma.cliente.count({ where }),
    ]);

    const [countsByCliente, saldosPendentes] = await Promise.all([
      getComandaCountsByClienteIds(items.map((c) => c.id)),
      getSaldosPendentesPorCliente(items.map((c) => c.id)),
    ]);
    const liveStats = await getLiveStatsByClienteIds(user.cervejariaId!, items.map((c) => c.id));

    return {
      items: items.map((cliente) => {
        const counts = countsByCliente.get(cliente.id) ?? { abertas: 0, fechadas: 0 };
        return serializeCliente(
          cliente,
          buildExclusaoMeta(cliente.isSistema, counts),
          saldosPendentes.get(cliente.id) ?? 0,
          liveStats.get(cliente.id) ?? null,
        );
      }),
      pagination: { page, limit, total, pages: Math.ceil(total / limit) },
    };
  });

  app.get('/:id/historico', { preHandler: [requirePermissao(app, 'clients.manage')] }, async (request, reply) => {
    const user = getTenantUser(app, request);
    const { id } = request.params as { id: string };
    const { page, limit } = historicoQuerySchema.parse(request.query);
    const skip = (page - 1) * limit;

    const cliente = await prisma.cliente.findFirst({
      where: { id, cervejariaId: user.cervejariaId, isSistema: false },
      select: { id: true },
    });
    if (!cliente) return reply.status(404).send({ error: 'Cliente não encontrado' });

    const where: Prisma.ComandaWhereInput = {
      clienteId: id,
      status: { in: ['FECHADA', 'CANCELADA'] },
      tipo: { not: 'AVULSA' },
    };

    const [comandas, total] = await Promise.all([
      prisma.comanda.findMany({
        where,
        include: {
          evento: { select: { id: true, nome: true, local: true, data: true } },
          pontoVenda: { select: { id: true, nome: true } },
          ocorrencia: { select: { id: true, nome: true, data: true, agenda: { select: { id: true, nome: true } } } },
          contaReceber: { select: { valorOriginal: true } },
          itens: {
            include: { produto: { select: { id: true, nome: true, tipo: true, formato: true } }, pedidoCozinha: { select: { status: true } } },
            orderBy: { createdAt: 'asc' },
          },
          pagamentos: true,
        },
        orderBy: { updatedAt: 'desc' },
        skip,
        take: limit,
      }),
      prisma.comanda.count({ where }),
    ]);

    return {
      items: comandas.map((c) => ({
        id: c.id,
        status: c.status,
        total: c.pagamentos.reduce((soma, pagamento) => soma + toNumber(pagamento.valor), 0),
        totalComanda: toNumber(c.total),
        desconto: toNumber(c.desconto),
        valorPendente: c.contaReceber
          ? Math.max(0, toNumber(c.contaReceber.valorOriginal) - c.pagamentos.reduce((soma, pagamento) => soma + toNumber(pagamento.valor), 0))
          : (c.status === 'CANCELADA' ? 0 : Math.max(0, toNumber(c.total) - c.pagamentos.reduce((soma, pagamento) => soma + toNumber(pagamento.valor), 0))),
        fechadaEm: c.fechadaEm ?? c.updatedAt,
        evento: c.evento,
        pontoVenda: c.pontoVenda,
        ocorrencia: c.ocorrencia,
        itens: c.itens.map((i) => ({
          id: i.id,
          produto: i.produto?.nome ?? i.nome,
          volumeMl: i.volumeMl,
          quantidade: i.quantidade,
          precoUnit: toNumber(i.precoUnit),
          subtotal: toNumber(i.precoUnit) * i.quantidade,
          canceladoEm: i.canceladoEm,
          cancelamentoPendenteEm: i.cancelamentoPendenteEm,
          statusEntrega: i.pedidoCozinha?.status ?? null,
        })),
        pagamentos: c.pagamentos.map((p) => ({
          forma: p.forma,
          valor: toNumber(p.valor),
        })),
      })),
      pagination: { page, limit, total, pages: Math.ceil(total / limit) },
    };
  });

  app.get('/:id', { preHandler: [requirePermissao(app, 'clients.manage')] }, async (request, reply) => {
    const user = getTenantUser(app, request);
    const { id } = request.params as { id: string };

    const cliente = await prisma.cliente.findFirst({
      where: { id, cervejariaId: user.cervejariaId, isSistema: false },
      include: clienteInclude,
    });
    if (!cliente) return reply.status(404).send({ error: 'Cliente não encontrado' });

    return serializeClienteWithExclusao(cliente);
  });

  app.post('/', { preHandler: [requirePermissao(app, 'clients.manage')] }, async (request, reply) => {
    const user = getTenantUser(app, request);
    const body = createClienteSchema.parse(request.body);
    const telefone = normalizePhone(body.telefone);

    if (!telefone) {
      return reply.status(400).send({ error: 'Telefone inválido. Informe DDD + número (10 ou 11 dígitos).' });
    }

    const existing = await prisma.cliente.findFirst({
      where: { cervejariaId: user.cervejariaId, telefone },
    });
    if (existing) {
      return reply.status(409).send({ error: 'Já existe cliente com este telefone', clienteId: existing.id });
    }

    const now = new Date();
    const cliente = await prisma.cliente.create({
      data: {
        nome: formatPersonName(body.nome),
        telefone,
        email: body.email?.trim() || null,
        dataNascimento: body.dataNascimento ? new Date(body.dataNascimento) : null,
        optInMarketing: body.optInMarketing ?? false,
        optInEm: body.optInMarketing ? now : null,
        observacoes: body.observacoes?.trim() || null,
        cadastradoVia: 'STAFF',
        cervejariaId: user.cervejariaId!,
      },
      include: clienteInclude,
    });

    return reply.status(201).send(serializeCliente(cliente));
  });

  app.patch('/:id', { preHandler: [requirePermissao(app, 'clients.manage')] }, async (request, reply) => {
    const user = getTenantUser(app, request);
    const { id } = request.params as { id: string };
    const body = patchClienteSchema.parse(request.body);
    const persistedUser = await prisma.usuario.findFirst({
      where: { id: user.sub, cervejariaId: user.cervejariaId! },
      select: { papel: true },
    });
    const isDono = persistedUser?.papel === 'DONO';

    const existing = await prisma.cliente.findFirst({
      where: { id, cervejariaId: user.cervejariaId },
    });
    if (!existing) return reply.status(404).send({ error: 'Cliente não encontrado' });

    if (!isDono && (body.observacoes !== undefined || body.ativo !== undefined || body.optInMarketing !== undefined || body.email !== undefined || body.dataNascimento !== undefined)) {
      return reply.status(403).send({ error: 'Apenas o proprietário pode alterar estes campos' });
    }

    let telefone = existing.telefone;
    if (body.telefone !== undefined) {
      telefone = normalizePhone(body.telefone);
      // Campo vazio remove o telefone; número incompleto não pode remover calado.
      if (!telefone && body.telefone?.trim()) {
        return reply.status(400).send({ error: 'Telefone inválido. Informe DDD + número (10 ou 11 dígitos).' });
      }
      if (telefone) {
        const conflict = await prisma.cliente.findFirst({
          where: { cervejariaId: user.cervejariaId, telefone, NOT: { id } },
        });
        if (conflict) {
          return reply.status(409).send({ error: 'Telefone já usado por outro cliente', clienteId: conflict.id });
        }
      }
    }

    const now = new Date();
    const optInMarketing = body.optInMarketing ?? existing.optInMarketing;

    const nomeNovo = body.nome !== undefined ? formatPersonName(body.nome) : undefined;
    const { cliente, comandasAtualizadas } = await prisma.$transaction(async (tx) => {
      // A comanda criada pela tela "Nova comanda" usa o nome do cliente como
      // identificador. Igualdade com o nome anterior distingue esse rótulo de
      // apelidos personalizados; mesa, ficha e comandas fechadas ficam fora.
      const candidatas = nomeNovo && nomeNovo !== existing.nome
        ? await tx.comanda.findMany({
            where: {
              origem: 'CAIXA',
              clienteId: id,
              status: 'ABERTA',
              tipo: 'APELIDO',
              identificador: existing.nome,
              pontoVenda: { cervejariaId: user.cervejariaId },
            },
            select: { id: true },
          })
        : [];

      const clienteAtualizado = await tx.cliente.update({
        where: { id },
        data: {
          ...(nomeNovo !== undefined ? { nome: nomeNovo } : {}),
          ...(body.telefone !== undefined ? { telefone } : {}),
          ...(isDono && body.email !== undefined ? { email: body.email?.trim() || null } : {}),
          ...(isDono && body.dataNascimento !== undefined
            ? { dataNascimento: body.dataNascimento ? new Date(body.dataNascimento) : null }
            : {}),
          ...(isDono && body.observacoes !== undefined ? { observacoes: body.observacoes?.trim() || null } : {}),
          ...(isDono && body.ativo !== undefined ? { ativo: body.ativo } : {}),
          ...(isDono && body.optInMarketing !== undefined
            ? {
                optInMarketing,
                optInEm: optInMarketing ? now : null,
              }
            : {}),
        },
        include: clienteInclude,
      });

      const idsAtualizados: string[] = [];
      for (const candidata of candidatas) {
        const resultado = await tx.comanda.updateMany({
          where: {
            id: candidata.id,
            origem: 'CAIXA',
            clienteId: id,
            status: 'ABERTA',
            tipo: 'APELIDO',
            identificador: existing.nome,
            pontoVenda: { cervejariaId: user.cervejariaId },
          },
          data: { identificador: nomeNovo },
        });
        if (resultado.count > 0) idsAtualizados.push(candidata.id);
      }
      return { cliente: clienteAtualizado, comandasAtualizadas: idsAtualizados };
    });

    for (const comandaId of comandasAtualizadas) {
      notificarComandaOperacaoAtualizada(app, user.cervejariaId!, comandaId);
    }

    return serializeClienteWithExclusao(cliente);
  });

  app.post('/:id/unir', { preHandler: [requireDonoAtual(app)] }, async (request, reply) => {
    const user = getTenantUser(app, request);
    const { id } = request.params as { id: string };
    const body = z.object({ fonteId: z.string().min(1) }).parse(request.body);

    try {
      const result = await mergeClientes({
        cervejariaId: user.cervejariaId!,
        destinoId: id,
        fonteId: body.fonteId,
      });

      const cliente = await prisma.cliente.findFirstOrThrow({
        where: { id, cervejariaId: user.cervejariaId },
        include: clienteInclude,
      });

      return {
        ...(await serializeClienteWithExclusao(cliente)),
        comandasMovidas: result.comandasMovidas,
        pedidosMovidos: result.pedidosMovidos,
      };
    } catch (err) {
      if (err instanceof ClienteMergeError) {
        return reply.status(err.statusCode).send({ error: err.message });
      }
      throw err;
    }
  });

  app.delete('/:id', { preHandler: [requireDonoAtual(app)] }, async (request, reply) => {
    const user = getTenantUser(app, request);
    const { id } = request.params as { id: string };

    const blockReason = await assertClientePodeExcluir(id, user.cervejariaId!);
    if (blockReason === 'Cliente não encontrado') {
      return reply.status(404).send({ error: blockReason });
    }
    if (blockReason) {
      return reply.status(409).send({ error: blockReason });
    }

    // TAP-223: sem cascata no banco. As comandas canceladas ficam (histórico)
    // sem o vínculo; qualquer outro histórico ligado faz o banco recusar.
    try {
      await prisma.$transaction(async (tx) => {
        await desvincularComandasCanceladasDoCliente(tx, id);
        await tx.cliente.delete({ where: { id } });
      });
    } catch (err) {
      if (isForeignKeyViolation(err)) {
        return reply.status(409).send({ error: 'Cliente com histórico registrado não pode ser excluído.' });
      }
      throw err;
    }
    return reply.status(204).send();
  });

  // LGPD (TAP-227): apaga os dados pessoais e mantém as vendas. Só o dono; idempotente.
  app.post('/:id/anonimizar', { preHandler: [requireDonoAtual(app)] }, async (request, reply) => {
    const user = getTenantUser(app, request);
    const { id } = z.object({ id: z.string().min(1) }).parse(request.params);

    try {
      const anonimizacao = await anonimizarCliente({ cervejariaId: user.cervejariaId!, clienteId: id });
      const cliente = await prisma.cliente.findFirstOrThrow({
        where: { id, cervejariaId: user.cervejariaId },
        include: clienteInclude,
      });
      return { ...(await serializeClienteWithExclusao(cliente)), anonimizacao };
    } catch (err) {
      if (err instanceof ClienteAnonimizarError) {
        return reply.status(err.statusCode).send({ error: err.message });
      }
      throw err;
    }
  });

  app.post('/find-or-create', { preHandler: [requirePermissao(app, 'clients.manage')] }, async (request, reply) => {
    const user = getTenantUser(app, request);
    const body = createClienteSchema.parse(request.body);

    let cliente;
    try {
      cliente = await resolveClienteParaComanda({
        cervejariaId: user.cervejariaId!,
        nome: body.nome,
        telefone: body.telefone,
        cadastradoVia: 'STAFF',
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Telefone inválido';
      return reply.status(400).send({ error: message });
    }

    const full = await prisma.cliente.findUniqueOrThrow({
      where: { id: cliente.id },
      include: clienteInclude,
    });
    return serializeClienteWithExclusao(full);
  });
}
