import type { FastifyInstance } from 'fastify';
import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../lib/prisma.js';
import { addActionFact, setActionFilters, setActionInput, setActionName } from '../../lib/functional/action-scope.js';
import { comandaDaChave, comandaDaChaveAposConflito, frasePagamentoItensRepetido, frasePagamentoRepetido, registrarChave } from '../../lib/operacao/idempotencia.js';
import { fraseAvisoCliente, fraseClienteComanda, fraseItensPagos, fraseQuantidadeItem, fraseSolicitacaoPagamentoAtendida } from '../../lib/functional/frases-operacao.js';
import { getAuthUser } from '../../types/auth.js';
import { allocatePagamentosToComandas, type PagamentoInput } from '../../lib/fechar-comanda.js';
import {
  centavos,
  criarPedidos,
  diaOperacional,
  CAIXA_VENDA_TX,
  itensNaContaDaComanda,
  quantidadePagaDoItem,
  reais,
  resolverItens,
  resolverPagamentos,
  resumoComanda,
  subtotalComandaEmCentavos,
} from '../../lib/operacao/venda.js';
import {
  STATUS_NA_FILA,
  marcarPedidosBalcaoAtendidos,
  notificarPedidoNovo,
  notificarPedidosDaComanda,
  notificarComandaOperacaoAtualizada,
  estacaoBloqueiaFechamento,
  mensagemFechamentoBloqueado,
} from '../../lib/operacao/cozinha.js';
import { estacaoDoPedido } from '../../lib/operacao/estacao-preparo.js';
import { assertCaixaAberto, lockCaixaEmTx } from '../../lib/operacao/caixa.js';
import { proximoNumeroComandaOperacaoTurno } from '../../lib/comanda-numero.js';
import { assertPodeDarDescontoOperacao, DescontoInvalidoError } from '../../lib/operacao/desconto.js';
import { inventoryService } from '../../services/inventory-service.js';
import { escolhasComboSchema } from '../../lib/operacao/combo.js';
import {
  removeItemFromComandaOperacao,
  updateItemQuantidadeComandaOperacao,
} from '../../lib/operacao/comanda-itens.js';
import { registrarTransacao } from '../../lib/transacao-log.js';
import { registrarCancelamentoComanda } from '../../lib/functional/cancelamento.js';
import { recordPaymentRequestTransition } from '../../lib/payment-request-observability.js';
import {
  INCLUDE_COMANDA_OPERACAO,
  fecharComandaOperacaoInTx,
  recalcComandaTotalOperacao,
  whereComandaOperacao,
} from '../../lib/operacao/comanda-adapter.js';
import { lockComandaItemsInTx, lockComandasInTx } from '../../lib/comanda-service.js';
import { resolveClienteParaComanda, TelefoneConflitoError } from '../../lib/cliente-resolver.js';
import { normalizePhone } from '../../lib/phone.js';
import { assertCommandOccurrenceMatchesSession } from '../../lib/operacao/contexto-ocorrencia.js';
import { requireFechamentoGrupo, requirePermissao, requirePermissaoOuDono, requirePermissaoQuantidadeItem, usuarioPode } from '../../lib/operacao/permissoes.js';
import { assertMesmasPendencias, dividirPagamentos, fraseCobrouPendencias, listarPendenciasCliente, resumoPendencias } from '../../lib/operacao/pendencias-cliente.js';
import { recalculateClienteStats } from '../../lib/cliente-stats.js';
import { DomainError } from '../../lib/domain-error.js';
import { assertCabeNoQueFalta, montarPagamentoParcial } from '../../lib/operacao/pagamento-parcial.js';

const itemSchema = z.object({
  produtoId: z.string().min(1),
  quantidade: z.number().int().positive().max(999),
  tapId: z.string().min(1).optional(),
  volumeMl: z.number().int().positive().optional(),
  paraViagem: z.boolean().default(false),
  observacao: z.string().trim().max(280).optional(),
  opcionais: z.array(z.object({ opcionalId: z.string().min(1), quantidade: z.number().int().positive().max(99).optional() })).optional(),
  escolhasCombo: escolhasComboSchema,
}).strict();

const pagamentoSchema = z.object({
  forma: z.enum(['DINHEIRO', 'PIX', 'CARTAO_DEBITO', 'CARTAO_CREDITO']),
  valor: z.number().positive(),
  valorRecebido: z.number().positive().optional(),
});

const abrirComandaSchema = z.object({
  pontoVendaId: z.string().min(1),
  tipo: z.enum(['APELIDO', 'MESA', 'FICHA']),
  identificador: z.string().trim().min(1).max(60),
  /** Itens ja no ato de abrir, para o atendente nao precisar de duas telas. */
  itens: z.array(itemSchema).default([]),
  clienteId: z.string().min(1).optional(),
  clienteNome: z.string().trim().min(1).max(120).optional(),
  clienteTelefone: z.string().optional(),
  paraViagem: z.boolean().default(false),
  observacao: z.string().trim().max(280).optional(),
  ocorrenciaId: z.never().optional(),
});

const adicionarPedidoSchema = z.object({
  itens: z.array(itemSchema).min(1),
  idempotencyKey: z.string().uuid(),
  paraViagem: z.boolean().default(false),
  observacao: z.string().trim().max(280).optional(),
  ocorrenciaId: z.never().optional(),
});

const pagarSchema = z.object({
  pagamentos: z.array(pagamentoSchema).default([]),
  deixarPendente: z.boolean().default(false),
  /** TAP-213: UUID por cobrança; reenviar devolve a comanda já fechada em vez de recusar com 409. */
  idempotencyKey: z.string().uuid().optional(),
  /** TAP-233: cobrar junto as contas pendentes do cliente que o atendente viu na tela. */
  cobrarPendencias: z.object({ contaIds: z.array(z.string().min(1)).min(1).max(50) }).strict().optional(),
});

/** TAP-232: pagar parte da conta escolhendo itens, com a comanda aberta. */
const pagarItensSchema = z.object({
  itens: z.array(z.object({
    itemId: z.string().min(1),
    quantidade: z.number().int().min(1).max(999),
  })).min(1, 'Escolha ao menos um item para pagar').max(200),
  pagamentos: z.array(pagamentoSchema).min(1, 'Informe como o cliente pagou').max(10),
  idempotencyKey: z.string().uuid(),
});

const descontoSchema = z.object({
  desconto: z.number().min(0),
});

const itemQuantidadeSchema = z.object({
  quantidade: z.number().int().positive().max(999),
});

const cancelarItemSchema = z.object({
  quantidade: z.number().int().positive().max(999).optional(),
  quantidadeEsperada: z.number().int().positive().max(999).optional(),
  motivo: z.string().trim().min(3).max(500).optional(),
  tratamentoEstoque: z.enum(['ERRO_LANCAMENTO', 'PREPARADO_ENTREGUE_OU_PERDIDO']).optional(),
  idempotencyKey: z.string().uuid().optional(),
}).default({});

const clienteSchema = z.object({ clienteId: z.string().min(1).nullable() });

const fecharGrupoSchema = z.object({
  comandaIds: z.array(z.string().min(1)).min(2),
  pagamentos: z.array(pagamentoSchema).min(1),
});

export async function comandasOperacaoRoutes(app: FastifyInstance) {
  app.delete('/:id/solicitacao-pagamento', { preHandler: [requirePermissao(app, 'command.operate')] }, async (request, reply) => {
    const { cervejariaId } = request.operacao;
    const { id } = z.object({ id: z.string().min(1) }).parse(request.params);
    const result = await prisma.comanda.updateMany({
      where: whereComandaOperacao(cervejariaId, { id, status: 'ABERTA', solicitacaoPagamentoEm: { not: null } }),
      data: { solicitacaoPagamentoEm: null },
    });
    if (!result.count) return reply.status(404).send({ error: 'Solicitação pendente não encontrada' });
    const numeroComanda = await prisma.comanda.findFirst({ where: whereComandaOperacao(cervejariaId, { id }), select: { numero: true } });
    addActionFact(fraseSolicitacaoPagamentoAtendida(numeroComanda?.numero));
    recordPaymentRequestTransition('resolved', {
      cervejariaId,
      comandaId: id,
      route: request.routeOptions.url ?? request.url.split('?')[0] ?? request.url,
      method: request.method,
      statusCode: 200,
    });
    notificarComandaOperacaoAtualizada(app, cervejariaId, id);
    return { ok: true };
  });

  app.get('/', { preHandler: [requirePermissao(app, 'command.read')] }, async (request, reply) => {
    const { cervejariaId } = request.operacao;
    setActionName('comanda.filtrar');
    const filtros = z
      .object({
        status: z.enum(['ABERTA', 'FECHADA', 'CANCELADA']).default('ABERTA'),
        pontoVendaId: z.string().optional(),
        dia: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .optional(),
        sessaoCaixaId: z.string().min(1).optional(),
      })
      .superRefine((query, context) => {
        if (query.sessaoCaixaId && !query.pontoVendaId) {
          context.addIssue({ code: z.ZodIssueCode.custom, message: 'pontoVendaId é obrigatório com sessaoCaixaId', path: ['pontoVendaId'] });
        }
      })
      .parse(request.query);
    // Filtros efetivos (após default do status), não a query string crua.
    setActionFilters(filtros, 'ComandaFiltro');
    const { status, pontoVendaId, dia, sessaoCaixaId } = filtros;

    let filtroSessao: Prisma.ComandaWhereInput | undefined;
    if (sessaoCaixaId) {
      const sessao = await prisma.sessaoCaixaOperacao.findFirst({
        where: { id: sessaoCaixaId, cervejariaId, pontoVendaId },
        select: { id: true, diaOperacional: true, abertoEm: true },
      });
      if (!sessao) return reply.status(404).send({ error: 'Sessão de caixa não encontrada neste ponto de venda' });

      filtroSessao = { sessaoCaixaRealizacaoId: sessao.id };
    }

    const diaOperacionalFiltro = dia
      ? diaOperacional(new Date(`${dia}T12:00:00.000Z`))
      : undefined;

    const comandas = await prisma.comanda.findMany({
      where: whereComandaOperacao(cervejariaId, {
        status,
        ...(pontoVendaId ? { pontoVendaId } : {}),
        ...(diaOperacionalFiltro ? { diaOperacional: diaOperacionalFiltro } : {}),
        ...(filtroSessao ? { AND: [filtroSessao] } : {}),
        ...(status === 'ABERTA' ? { tipo: { not: 'AVULSA' } } : {}),
      }),
      include: INCLUDE_COMANDA_OPERACAO,
      orderBy: { createdAt: 'asc' },
    });

    return comandas.map((comanda) => resumoComanda(comanda, request.operacao.cobrancaAoLancar));
  });

  app.get('/:id/espelho-turno', { preHandler: [requirePermissao(app, 'command.read')] }, async (request, reply) => {
    const { cervejariaId } = request.operacao;
    const { id } = z.object({ id: z.string().min(1) }).parse(request.params);
    const { pontoVendaId, sessaoCaixaId, contexto } = z.object({
      pontoVendaId: z.string().min(1),
      sessaoCaixaId: z.string().min(1),
      contexto: z.enum(['VENDA', 'CANCELAMENTO_TURNO', 'RECEBIMENTO_DIVIDA_ANTERIOR']).default('VENDA'),
    }).parse(request.query);

    const sessao = await prisma.sessaoCaixaOperacao.findFirst({
      where: { id: sessaoCaixaId, cervejariaId, pontoVendaId, status: 'FECHADO', fechadoEm: { not: null } },
      select: { id: true, cervejariaId: true, pontoVendaId: true, diaOperacional: true, abertoEm: true, fechadoEm: true, tipoEncerramento: true },
    });
    if (!sessao?.fechadoEm) return reply.status(404).send({ error: 'Turno não encontrado neste ponto de venda' });

    const associacoesVenda: Prisma.ComandaWhereInput[] = [{ sessaoCaixaRealizacaoId: sessao.id }];
    if (sessao.tipoEncerramento !== 'ADMINISTRATIVO') {
      associacoesVenda.push({
        AND: [
          { sessaoCaixaRealizacaoId: null },
          { diaOperacional: sessao.diaOperacional },
          { fechadaEm: { gte: sessao.abertoEm, lte: sessao.fechadoEm } },
        ],
      });
    }
    let comanda = contexto === 'VENDA' ? await prisma.comanda.findFirst({
      where: whereComandaOperacao(cervejariaId, {
        id,
        pontoVendaId: sessao.pontoVendaId,
        status: 'FECHADA',
        OR: associacoesVenda,
      }),
      include: {
        ...INCLUDE_COMANDA_OPERACAO,
        pontoVenda: { select: { id: true, nome: true, cervejaria: { select: { configuracaoOperacional: { select: { kitchenItemsChargeAtLaunch: true, barItemsChargeAtLaunch: true } } } } } },
        ocorrencia: { select: { id: true, nome: true, data: true, horaInicio: true, horaFim: true, agenda: { select: { id: true, nome: true } } } },
        itens: {
          orderBy: { createdAt: 'asc' },
          include: { produto: true, opcionais: true, cancelamentosEntregue: { orderBy: { createdAt: 'asc' } } },
        },
      },
    }) : contexto === 'CANCELAMENTO_TURNO' ? await prisma.comanda.findFirst({
      where: whereComandaOperacao(cervejariaId, {
        id,
        pontoVendaId: sessao.pontoVendaId,
        status: 'CANCELADA',
        sessaoCaixaRealizacaoId: sessao.id,
      }),
      include: {
        ...INCLUDE_COMANDA_OPERACAO,
        pontoVenda: { select: { id: true, nome: true, cervejaria: { select: { configuracaoOperacional: { select: { kitchenItemsChargeAtLaunch: true, barItemsChargeAtLaunch: true } } } } } },
        ocorrencia: { select: { id: true, nome: true, data: true, horaInicio: true, horaFim: true, agenda: { select: { id: true, nome: true } } } },
        itens: { orderBy: { createdAt: 'asc' }, include: { produto: true, opcionais: true, cancelamentosEntregue: { orderBy: { createdAt: 'asc' } } } },
      },
    }) : null;
    const pagamentoRecebimentoAnterior = contexto === 'RECEBIMENTO_DIVIDA_ANTERIOR'
      ? await prisma.pagamento.findFirst({
          where: { comandaId: id, sessaoCaixaId: sessao.id, contaReceberId: { not: null } },
          select: { id: true },
        })
      : null;
    if (!comanda && pagamentoRecebimentoAnterior) {
      comanda = await prisma.comanda.findFirst({
        where: whereComandaOperacao(cervejariaId, { id, pontoVendaId: sessao.pontoVendaId, status: 'FECHADA' }),
        include: {
          ...INCLUDE_COMANDA_OPERACAO,
          pontoVenda: { select: { id: true, nome: true, cervejaria: { select: { configuracaoOperacional: { select: { kitchenItemsChargeAtLaunch: true, barItemsChargeAtLaunch: true } } } } } },
          ocorrencia: { select: { id: true, nome: true, data: true, horaInicio: true, horaFim: true, agenda: { select: { id: true, nome: true } } } },
          itens: {
            orderBy: { createdAt: 'asc' },
            include: { produto: true, opcionais: true, cancelamentosEntregue: { orderBy: { createdAt: 'asc' } } },
          },
        },
      });
    }
    if (!comanda) return reply.status(404).send({ error: 'Comanda não encontrada neste turno' });

    const resumo = resumoComanda(comanda, request.operacao.cobrancaAoLancar);
    const recebido = comanda.pagamentos.reduce((soma, pagamento) => soma + Number(pagamento.valor), 0);
    return {
      ...resumo,
      // A venda fechada preserva total e desconto. O subtotal de consulta deriva
      // desses snapshots persistidos, sem aplicar configuração ou catálogo atual.
      subtotal: Number(comanda.total) + Number(comanda.desconto),
      total: Number(comanda.total),
      desconto: Number(comanda.desconto),
      valorEmAberto: Math.max(0, Number(comanda.total) - recebido),
      pontoVenda: comanda.pontoVenda,
      turno: {
        id: sessao.id,
        abertoEm: sessao.abertoEm,
        fechadoEm: sessao.fechadoEm,
      },
      contextoTurno: contexto === 'RECEBIMENTO_DIVIDA_ANTERIOR'
        ? 'RECEBIMENTO_DIVIDA_ANTERIOR'
        : contexto === 'CANCELAMENTO_TURNO'
          ? 'CANCELAMENTO_TURNO'
        : comanda.sessaoCaixaRealizacaoId === sessao.id
          ? 'VINCULO_CONFIRMADO'
          : 'HISTORICO_SEM_VINCULO_CONFIAVEL',
      sessaoOrigemId: comanda.sessaoCaixaRealizacaoId,
      agendamento: comanda.ocorrencia ? {
        id: comanda.ocorrencia.id,
        nome: comanda.ocorrencia.nome,
        data: comanda.ocorrencia.data,
        horaInicio: comanda.ocorrencia.horaInicio,
        horaFim: comanda.ocorrencia.horaFim,
        agendaNome: comanda.ocorrencia.agenda?.nome ?? null,
      } : null,
      pagamentos: comanda.pagamentos.map((pagamento) => ({
        id: pagamento.id,
        forma: pagamento.forma,
        valor: Number(pagamento.valor),
        pagoEm: pagamento.pagoEm,
        sessaoCaixaId: pagamento.sessaoCaixaId,
        classificacaoTurno: pagamento.sessaoCaixaId === sessao.id
          ? 'NESTE_TURNO'
          : pagamento.pagoEm > sessao.fechadoEm!
            ? 'DEPOIS_DO_TURNO'
            : 'CONTEXTO_NAO_REGISTRADO',
      })),
      itensSemPedido: comanda.itens.filter((item) => !item.pedidoCozinhaId).map((item) => ({
        id: item.id,
        nome: item.nome,
        quantidade: item.quantidade,
        volumeMl: item.volumeMl,
        tapId: item.tapId,
        precoUnit: Number(item.precoUnit),
        subtotal: Number(item.precoUnit) * item.quantidade,
        canceladoEm: item.canceladoEm,
        cancelamentoPendenteEm: item.cancelamentoPendenteEm,
        opcionais: item.opcionais.map((opcional) => ({ nome: opcional.nome, precoAdicional: Number(opcional.precoAdicional), quantidade: opcional.quantidade })),
        cancelamentosEntregue: item.cancelamentosEntregue.map((cancelamento) => ({ quantidade: cancelamento.quantidade, valorRetirado: Number(cancelamento.valorRetirado), createdAt: cancelamento.createdAt })),
      })),
    };
  });

  app.post('/fechar-grupo', { preHandler: [requireFechamentoGrupo(app)] }, async (request, reply) => {
    const { cervejariaId } = request.operacao;
    const user = getAuthUser(request);
    const body = fecharGrupoSchema.parse(request.body);
    const uniqueIds = [...new Set(body.comandaIds)];
    if (uniqueIds.length !== body.comandaIds.length) {
      return reply.status(400).send({ error: 'Lista de comandas contém IDs duplicados' });
    }

    const comandas = await prisma.comanda.findMany({
      where: whereComandaOperacao(cervejariaId, {
        id: { in: uniqueIds },
        status: 'ABERTA',
        tipo: { not: 'AVULSA' },
      }),
      include: INCLUDE_COMANDA_OPERACAO,
    });

    if (comandas.length !== uniqueIds.length) {
      return reply.status(404).send({
        error: 'Uma ou mais comandas não foram encontradas, já foram fechadas ou são avulsas',
      });
    }

    const pontoIds = new Set(comandas.map((c) => c.pontoVendaId));
    if (pontoIds.size !== 1) {
      return reply.status(400).send({ error: 'Todas as comandas devem ser do mesmo ponto de venda' });
    }

    const pontoVendaId = comandas[0]!.pontoVendaId!;
    const dia = comandas[0]!.diaOperacional!;
    await assertCaixaAberto(cervejariaId, pontoVendaId, dia);

    const estacaoPendente = estacaoBloqueiaFechamento(
      comandas.flatMap((comanda) => comanda.pedidosOperacao),
      request.operacao.effectiveSettings,
    );
    if (estacaoPendente) {
      return reply.status(409).send({
        error: mensagemFechamentoBloqueado(estacaoPendente, true),
      });
    }

    const resumos = comandas.map((comanda) => resumoComanda(comanda, request.operacao.cobrancaAoLancar));
    const comandasComItens = resumos.filter((c) => c.total > 0);
    const comandasVazias = resumos.filter((c) => {
      const comanda = comandas.find((item) => item.id === c.id)!;
      return c.total === 0 && !comanda.pedidosOperacao.some((pedido) => pedido.status !== 'CANCELADO');
    });
    // TAP-232: cada comanda do grupo cobra o que falta (pagamentos parciais já recebidos ficam de fora).
    const totalGrupo = comandasComItens.reduce((sum, c) => sum + c.falta, 0);
    const totalPagamentos = body.pagamentos.reduce((sum, p) => sum + p.valor, 0);

    if (totalGrupo > 0 && Math.abs(totalPagamentos - totalGrupo) > 0.01) {
      return reply.status(400).send({
        error: `Total dos pagamentos (R$ ${totalPagamentos.toFixed(2)}) difere do total do grupo (R$ ${totalGrupo.toFixed(2)})`,
      });
    }

    if (totalGrupo === 0 && totalPagamentos > 0.01) {
      return reply.status(400).send({ error: 'Comandas vazias não exigem pagamento' });
    }

    let allocation: Map<string, PagamentoInput[]>;
    try {
      allocation = allocatePagamentosToComandas(
        comandasComItens.map((c) => ({ id: c.id, total: c.falta })),
        body.pagamentos,
      );
    } catch {
      return reply.status(400).send({ error: 'Falha ao alocar pagamentos entre comandas' });
    }

    const fechadaEm = new Date();

    const resultado = await prisma.$transaction(async (tx) => {
      await lockCaixaEmTx(tx, cervejariaId, pontoVendaId, dia);
      const sessao = await assertCaixaAberto(cervejariaId, pontoVendaId, dia, tx);
      await lockComandasInTx(tx, uniqueIds);
      const fechadas = [];
      const canceladas = [];

      for (const resumo of comandasVazias) {
        const comanda = await tx.comanda.findUniqueOrThrow({
          where: { id: resumo.id },
          include: INCLUDE_COMANDA_OPERACAO,
        });
        assertCommandOccurrenceMatchesSession(comanda, sessao);
        if (comanda.status !== 'ABERTA' || comanda.itens.length > 0) {
          throw new DomainError('COMANDAS_ALTERADAS', 409, 'Uma ou mais comandas foram alteradas antes do fechamento');
        }
        await inventoryService.reverseComanda(tx, {
          context: 'CAIXA',
          moduleEnabled: request.operacao.controlaEstoque,
          cervejariaId,
          comandaId: comanda.id,
          registradoPorId: user.sub,
        });
        const pedidosParaCancelar = await tx.pedidoOperacao.findMany({
          where: { comandaId: comanda.id, status: { in: STATUS_NA_FILA } },
          select: { id: true },
        });
        await tx.pedidoOperacao.updateMany({
          where: { comandaId: comanda.id, status: { in: STATUS_NA_FILA } },
          data: { status: 'CANCELAMENTO_PENDENTE' },
        });
        if (pedidosParaCancelar.length) {
          await tx.pedidoOperacaoStatusHistorico.createMany({
            data: pedidosParaCancelar.map(({ id }) => ({ pedidoId: id, status: 'CANCELAMENTO_PENDENTE' })),
          });
        }
        const cancelada = await tx.comanda.update({
          where: { id: comanda.id },
          data: { status: 'CANCELADA', fechadaEm, fechadoPorId: user.sub },
          include: INCLUDE_COMANDA_OPERACAO,
        });
        canceladas.push(resumoComanda(cancelada, request.operacao.cobrancaAoLancar));
      }

      for (const resumo of comandasComItens) {
        const pagamentosInput = allocation.get(resumo.id) ?? [];
        const pagamentos = resolverPagamentos(
          pagamentosInput as Parameters<typeof resolverPagamentos>[0],
          centavos(resumo.falta),
        );
        const comandaCompleta = comandas.find((c) => c.id === resumo.id)!;
        assertCommandOccurrenceMatchesSession(comandaCompleta, sessao);
        await fecharComandaOperacaoInTx(tx, {
          comanda: comandaCompleta,
          pagamentos,
          cervejariaId,
          usuarioId: user.sub,
          fechadaEm,
          sessaoCaixaId: sessao.id,
          cobrancaAoLancar: request.operacao.cobrancaAoLancar,
        });
        const fechada = await tx.comanda.findUniqueOrThrow({
          where: { id: resumo.id },
          include: INCLUDE_COMANDA_OPERACAO,
        });
        fechadas.push(resumoComanda(fechada, request.operacao.cobrancaAoLancar));
      }

      return { fechadas, canceladas };
    });

    for (const c of resultado.canceladas) {
      void registrarTransacao({
        cervejariaId,
        tipo: 'COMANDA_CANCELADA',
        usuarioId: user.sub,
        comandaId: c.id,
        metadata: { identificador: c.identificador, grupo: true, motivo: 'vazia' },
        payload: c,
      });
    }

    for (const c of resultado.fechadas) {
      void registrarTransacao({
        cervejariaId,
        tipo: 'COMANDA_FECHADA',
        usuarioId: user.sub,
        comandaId: c.id,
        metadata: { total: c.total, grupo: true },
        payload: c,
      });
    }

    void registrarTransacao({
      cervejariaId,
      tipo: 'COMANDA_GRUPO_FECHADO',
      usuarioId: user.sub,
      metadata: {
        qtdComandas: resultado.fechadas.length,
        qtdCanceladas: resultado.canceladas.length,
        totalGrupo,
        comandaIds: uniqueIds,
      },
      payload: {
        comandasFechadas: resultado.fechadas,
        comandasCanceladas: resultado.canceladas,
        pagamentos: body.pagamentos,
        totalGrupo,
      },
    });

    for (const c of [...resultado.fechadas, ...resultado.canceladas]) notificarComandaOperacaoAtualizada(app, cervejariaId, c.id);

    return {
      comandas: resultado.fechadas,
      canceladas: resultado.canceladas,
      totalGrupo,
    };
  });

  app.get('/:id', { preHandler: [requirePermissao(app, 'command.read')] }, async (request, reply) => {
    const { cervejariaId } = request.operacao;
    const { id } = request.params as { id: string };
    setActionName('comanda.consultar');

    const comanda = await prisma.comanda.findFirst({
      where: whereComandaOperacao(cervejariaId, { id }),
      include: INCLUDE_COMANDA_OPERACAO,
    });
    if (!comanda) return reply.status(404).send({ error: 'Comanda não encontrada' });

    const resumo = resumoComanda(comanda, request.operacao.cobrancaAoLancar);
    // TAP-233: quem atende precisa saber, ao abrir a comanda, que o cliente deixou conta para trás.
    if (comanda.status !== 'ABERTA' || !comanda.clienteId) return resumo;
    const pendencias = await listarPendenciasCliente(prisma, { cervejariaId, clienteId: comanda.clienteId, excluirComandaId: comanda.id });
    return pendencias.length > 0 ? { ...resumo, pendenciasCliente: resumoPendencias(pendencias) } : resumo;
  });

  /** Confirma Servir do portal: pedidos sem preparo passam RECEBIDO → ENTREGUE (rótulo Entregue no cliente). */
  app.post('/:id/atendimento-balcao', { preHandler: [requirePermissao(app, 'command.operate')] }, async (request, reply) => {
    const { cervejariaId } = request.operacao;
    const { id: comandaId } = request.params as { id: string };
    const body = z.object({
      pedidoIds: z.array(z.string().min(1)).min(1).max(50),
    }).parse(request.body);

    const comanda = await prisma.comanda.findFirst({
      where: whereComandaOperacao(cervejariaId, { id: comandaId, status: 'ABERTA' }),
      select: { id: true },
    });
    if (!comanda) return reply.status(404).send({ error: 'Comanda não encontrada ou já fechada.' });

    const atendidos = await prisma.$transaction(async (tx) =>
      marcarPedidosBalcaoAtendidos(tx, {
        cervejariaId,
        comandaId,
        pedidoIds: body.pedidoIds,
      }),
    );

    if (atendidos.length > 0) {
      notificarComandaOperacaoAtualizada(app, cervejariaId, comandaId);
    }

    return { atendidos };
  });

  app.patch('/:id/pedidos/:pedidoId/cliente-avisado', { preHandler: [requirePermissao(app, 'command.operate')] }, async (request, reply) => {
    const { cervejariaId } = request.operacao;
    const { id: comandaId, pedidoId } = request.params as { id: string; pedidoId: string };
    const configuracao = request.operacao.effectiveSettings;
    if (!configuracao?.whatsappPedidoProntoEnabled) {
      return reply.status(409).send({ error: 'O aviso pelo WhatsApp não está configurado para a comanda.' });
    }
    const pedidoEstacao = await prisma.pedidoOperacao.findFirst({
      where: { id: pedidoId, comandaId, cervejariaId },
      select: { numero: true, itensComanda: { select: { exigePreparo: true, estacaoPreparo: true } } },
    });
    // Quando o aviso é feito na tela da estação, a comanda não marca o envio.
    const estacaoAviso = pedidoEstacao ? estacaoDoPedido(pedidoEstacao.itensComanda) : null;
    if (estacaoAviso === 'BAR' ? configuracao.whatsappPedidoProntoNoBar : configuracao.whatsappPedidoProntoNaCozinha) {
      return reply.status(409).send({ error: 'O aviso pelo WhatsApp não está configurado para a comanda.' });
    }

    const comanda = await prisma.comanda.findFirst({
      where: whereComandaOperacao(cervejariaId, { id: comandaId, status: 'ABERTA' }),
      select: { id: true, numero: true, cliente: { select: { telefone: true } } },
    });
    if (!comanda) return reply.status(404).send({ error: 'Comanda não encontrada ou já fechada.' });
    if (!comanda.cliente?.telefone) {
      return reply.status(409).send({ error: 'Associe um cliente com telefone antes de marcar o aviso.' });
    }

    const agora = new Date();
    const atualizado = await prisma.pedidoOperacao.updateMany({
      where: {
        id: pedidoId,
        comandaId,
        cervejariaId,
        status: 'PRONTO',
        clienteAvisadoEm: null,
        itensComanda: {
          some: {
            exigePreparo: true,
            cancelamentoPendenteEm: null,
            canceladoEm: null,
          },
        },
      },
      data: { clienteAvisadoEm: agora },
    });
    if (atualizado.count === 0) {
      const pedidoAtual = await prisma.pedidoOperacao.findFirst({
        where: { id: pedidoId, comandaId, cervejariaId, status: 'PRONTO' },
        select: { clienteAvisadoEm: true },
      });
      if (!pedidoAtual) return reply.status(409).send({ error: 'Este pedido não está mais pronto.' });
      if (!pedidoAtual.clienteAvisadoEm) return reply.status(409).send({ error: 'Não foi possível atualizar o aviso.' });
      addActionFact(fraseAvisoCliente({ pedidoNumero: pedidoEstacao?.numero, comandaNumero: comanda.numero, repetido: true }));
      return { clienteAvisadoEm: pedidoAtual.clienteAvisadoEm };
    }

    notificarComandaOperacaoAtualizada(app, cervejariaId, comandaId);
    addActionFact(fraseAvisoCliente({ pedidoNumero: pedidoEstacao?.numero, comandaNumero: comanda.numero }));
    return { clienteAvisadoEm: agora };
  });

  app.patch('/:id/cliente', { preHandler: [requirePermissao(app, 'command.operate')] }, async (request, reply) => {
    const { cervejariaId } = request.operacao;
    const { id } = request.params as { id: string };
    const body = clienteSchema.parse(request.body);
    const comanda = await prisma.comanda.findFirst({
      where: whereComandaOperacao(cervejariaId, { id, status: 'ABERTA' }),
      select: { id: true },
    });
    if (!comanda) return reply.status(404).send({ error: 'Comanda não encontrada ou já fechada' });

    if (body.clienteId) {
      const cliente = await prisma.cliente.findFirst({
        where: { id: body.clienteId, cervejariaId, ativo: true, isSistema: false },
        select: { id: true },
      });
      if (!cliente) return reply.status(404).send({ error: 'Cliente não encontrado' });
    }

    const atualizada = await prisma.comanda.update({
      where: { id: comanda.id },
      data: { clienteId: body.clienteId },
      include: INCLUDE_COMANDA_OPERACAO,
    });
    notificarComandaOperacaoAtualizada(app, cervejariaId, comanda.id);
    addActionFact(fraseClienteComanda(atualizada.numero, Boolean(body.clienteId)));
    return resumoComanda(atualizada, request.operacao.cobrancaAoLancar);
  });

  app.post('/', { preHandler: [requirePermissao(app, 'command.operate')] }, async (request, reply) => {
    const { cervejariaId, temCozinha, temBar, controlaEstoque, tapsEnabled } = request.operacao;
    const user = getAuthUser(request);
    const body = abrirComandaSchema.parse(request.body);
    const dia = diaOperacional();

    const pontoVenda = await prisma.pontoVenda.findFirst({
      where: { id: body.pontoVendaId, cervejariaId, ativo: true },
    });
    if (!pontoVenda) return reply.status(404).send({ error: 'Ponto de venda não encontrado' });

    let clienteResolvido: { id: string } | null = null;
    if (body.clienteNome || body.clienteId) {
      const telefone = body.clienteTelefone ? normalizePhone(body.clienteTelefone) : null;
      if (body.clienteTelefone && !telefone) {
        return reply.status(400).send({ error: 'Telefone inválido. Informe DDD + número (10 ou 11 dígitos).' });
      }
      try {
        const cliente = await resolveClienteParaComanda({
          cervejariaId,
          // Só com clienteId: mantém o nome do cadastro (antes virava "Cliente").
          ...(body.clienteNome ? { nome: body.clienteNome } : {}),
          ...(telefone ? { telefone } : {}),
          ...(body.clienteId ? { clienteId: body.clienteId } : {}),
          cadastradoVia: 'COMANDA',
        });
        clienteResolvido = { id: cliente.id };
      } catch (err) {
        if (err instanceof TelefoneConflitoError) return reply.status(409).send({ error: err.message });
        return reply.status(400).send({ error: err instanceof Error ? err.message : 'Dados do cliente inválidos' });
      }
    }

    const resultado = await prisma.$transaction(async (tx) => {
      await lockCaixaEmTx(tx, cervejariaId, body.pontoVendaId, dia);
      const sessao = await assertCaixaAberto(cervejariaId, body.pontoVendaId, dia, tx);
      const diaTurno = sessao.diaOperacional;
      const jaAberta = await tx.comanda.findFirst({
        where: whereComandaOperacao(cervejariaId, {
          pontoVendaId: body.pontoVendaId,
          tipo: body.tipo,
          identificador: body.identificador,
          status: 'ABERTA',
          ocorrenciaId: sessao.ocorrenciaId ?? null,
        }),
      });
      if (jaAberta) return { kind: 'conflito' as const, jaAberta };

      const numero = await proximoNumeroComandaOperacaoTurno(
        tx,
        cervejariaId,
        body.pontoVendaId,
        sessao.abertoEm,
      );
      const criada = await tx.comanda.create({
        data: {
          origem: 'CAIXA',
          pontoVendaId: body.pontoVendaId,
          sessaoCaixaRealizacaoId: sessao.id,
          ocorrenciaId: sessao.ocorrenciaId ?? null,
          tipo: body.tipo,
          identificador: body.identificador,
          ...(clienteResolvido ? { clienteId: clienteResolvido.id } : {}),
          numero,
          diaOperacional: diaTurno,
          abertaPorId: user.sub,
          status: 'ABERTA',
          total: 0,
        },
      });

      let pedidosCriados: Awaited<ReturnType<typeof criarPedidos>> = [];
      if (body.itens.length > 0) {
        const itens = await resolverItens(tx, cervejariaId, body.itens, { sessaoCaixaId: sessao.id, tapsEnabled });
        pedidosCriados = await criarPedidos(tx, {
          cervejariaId,
          comandaId: criada.id,
          pontoVendaId: body.pontoVendaId,
          dia: diaTurno,
          criadoPorId: user.sub,
          paraViagem: body.paraViagem,
          observacao: body.observacao,
          itens,
          temCozinha,
          temBar,
          balcaoEntregueNoLancamento: true,
        });

        for (const { pedido, itens: itensPedido } of pedidosCriados) await inventoryService.consumeSale(tx, {
          context: 'CAIXA', moduleEnabled: controlaEstoque, cervejariaId,
          pontoVendaId: body.pontoVendaId, pedidoId: pedido.id, registradoPorId: user.sub, items: itensPedido,
        });
        await recalcComandaTotalOperacao(tx, criada.id, { cobrancaAoLancar: request.operacao.cobrancaAoLancar });
      }

      return {
        kind: 'criada' as const,
        comanda: await tx.comanda.findUniqueOrThrow({
          where: { id: criada.id },
          include: INCLUDE_COMANDA_OPERACAO,
        }),
        pedidos: pedidosCriados.map((item) => item.pedido),
      };
    }, CAIXA_VENDA_TX);

    if (resultado.kind === 'conflito') {
      return reply.status(409).send({
        error: `Já existe uma comanda aberta para ${body.identificador}`,
        comandaId: resultado.jaAberta.id,
      });
    }

    const { comanda, pedidos } = resultado;

    notificarComandaOperacaoAtualizada(app, cervejariaId, comanda.id);
    if (temCozinha || temBar) for (const pedido of pedidos) await notificarPedidoNovo(app, cervejariaId, pedido);

    const resumo = resumoComanda(comanda, request.operacao.cobrancaAoLancar);
    void registrarTransacao({
      cervejariaId,
      tipo: 'COMANDA_CRIADA',
      usuarioId: user.sub,
      comandaId: comanda.id,
      metadata: { identificador: body.identificador, tipo: body.tipo, numero: resumo.numero },
      payload: resumo,
    });

    for (const pedido of pedidos) {
      void registrarTransacao({
        cervejariaId,
        tipo: 'KITCHEN_ORDER_CREATED',
        usuarioId: user.sub,
        comandaId: comanda.id,
        entidadeTipo: 'comanda',
        entidadeId: comanda.id,
        metadata: { operation: 'comanda.itens.incluir', pedidoNumero: pedido.numero, qtdItens: body.itens.length, abertura: true },
        payload: { comanda: resumo, pedido, observacao: body.observacao ?? null },
      });
    }

    return reply.status(201).send(resumo);
  });

  app.post('/:id/pedidos', { preHandler: [requirePermissao(app, 'command.operate')] }, async (request, reply) => {
    const { cervejariaId, temCozinha, temBar, controlaEstoque, tapsEnabled } = request.operacao;
    const user = getAuthUser(request);
    const { id } = request.params as { id: string };
    setActionName('comanda.lancar_itens');
    const body = adicionarPedidoSchema.parse(request.body);
    setActionInput({ comandaId: id, ...body }, 'PedidoComanda');

    const comanda = await prisma.comanda.findFirst({
      where: whereComandaOperacao(cervejariaId, { id }),
    });
    if (!comanda) return reply.status(404).send({ error: 'Comanda não encontrada' });
    const pedidoPorChave = await prisma.portalPedidoOperacaoRequest.findUnique({
      where: { idempotencyKey: body.idempotencyKey },
      select: { cervejariaId: true, comandaId: true },
    });
    if (pedidoPorChave) {
      if (pedidoPorChave.cervejariaId !== cervejariaId || pedidoPorChave.comandaId !== id) {
        return reply.status(409).send({ error: 'Esta chave de envio já foi utilizada em outra operação.' });
      }
      const atual = await prisma.comanda.findFirst({
        where: whereComandaOperacao(cervejariaId, { id }),
        include: INCLUDE_COMANDA_OPERACAO,
      });
      if (!atual) return reply.status(404).send({ error: 'Comanda não encontrada' });
      return reply.status(200).send(resumoComanda(atual, request.operacao.cobrancaAoLancar));
    }
    if (comanda.status !== 'ABERTA') {
      return reply.status(409).send({ error: 'Esta comanda já foi fechada' });
    }

    const { atualizada, pedidos, idempotente } = await prisma.$transaction(async (tx) => {
      await lockCaixaEmTx(tx, cervejariaId, comanda.pontoVendaId!, comanda.diaOperacional!);
      const sessaoAtual = await assertCaixaAberto(
        cervejariaId,
        comanda.pontoVendaId!,
        comanda.diaOperacional!,
        tx,
      );
      await lockComandaItemsInTx(tx, id);
      const comandaAtual = await tx.comanda.findFirst({
        where: whereComandaOperacao(cervejariaId, { id, status: 'ABERTA' }),
      });
      if (!comandaAtual) {
        throw new DomainError('COMANDA_FECHADA', 409, 'Esta comanda já foi fechada');
      }
      assertCommandOccurrenceMatchesSession(comandaAtual, sessaoAtual);

      const repeticao = await tx.portalPedidoOperacaoRequest.findUnique({
        where: { idempotencyKey: body.idempotencyKey },
        select: { cervejariaId: true, comandaId: true },
      });
      if (repeticao) {
        if (repeticao.cervejariaId !== cervejariaId || repeticao.comandaId !== id) {
          throw new DomainError('CHAVE_ENVIO_REUTILIZADA', 409, 'Esta chave de envio já foi utilizada em outra operação.');
        }
        return {
          atualizada: await tx.comanda.findUniqueOrThrow({ where: { id: comandaAtual.id }, include: INCLUDE_COMANDA_OPERACAO }),
          pedidos: [],
          idempotente: true,
        };
      }

      await tx.portalPedidoOperacaoRequest.create({
        data: { idempotencyKey: body.idempotencyKey, cervejariaId, comandaId: id },
      });

      const itens = await resolverItens(tx, cervejariaId, body.itens, { sessaoCaixaId: sessaoAtual.id, tapsEnabled });
      const pedidosCriados = await criarPedidos(tx, {
        cervejariaId,
        comandaId: comandaAtual.id,
        pontoVendaId: comandaAtual.pontoVendaId!,
        dia: comandaAtual.diaOperacional!,
        criadoPorId: user.sub,
        paraViagem: body.paraViagem,
        observacao: body.observacao,
        itens,
        temCozinha,
        temBar,
        balcaoEntregueNoLancamento: true,
      });

      for (const { pedido, itens: itensPedido } of pedidosCriados) await inventoryService.consumeSale(tx, {
        context: 'CAIXA', moduleEnabled: controlaEstoque, cervejariaId,
        pontoVendaId: comandaAtual.pontoVendaId!, pedidoId: pedido.id, registradoPorId: user.sub, items: itensPedido,
      });

      await recalcComandaTotalOperacao(tx, comandaAtual.id, { cobrancaAoLancar: request.operacao.cobrancaAoLancar });

      return {
        atualizada: await tx.comanda.findUniqueOrThrow({
          where: { id: comandaAtual.id },
          include: INCLUDE_COMANDA_OPERACAO,
        }),
        pedidos: pedidosCriados.map((item) => item.pedido),
        idempotente: false,
      };
    }, CAIXA_VENDA_TX);

    if (idempotente) {
      return reply.status(200).send(resumoComanda(atualizada, request.operacao.cobrancaAoLancar));
    }

    notificarComandaOperacaoAtualizada(app, cervejariaId, comanda.id);
    if (temCozinha || temBar) for (const pedido of pedidos) await notificarPedidoNovo(app, cervejariaId, pedido);

    const resumo = resumoComanda(atualizada, request.operacao.cobrancaAoLancar);
    void registrarTransacao({
      cervejariaId,
      tipo: 'KITCHEN_ORDER_CREATED',
      usuarioId: user.sub,
      comandaId: comanda.id,
      entidadeTipo: 'comanda',
      entidadeId: comanda.id,
      metadata: {
        operation: 'comanda.itens.incluir',
        pedidos: pedidos.map((pedido) => ({ id: pedido.id, numero: pedido.numero })),
        qtdItens: body.itens.length,
      },
      payload: { comanda: resumo, pedidos, observacao: body.observacao ?? null },
    });

    return reply.status(201).send(resumo);
  });

  app.delete('/:comandaId/itens/:itemId', { preHandler: [requirePermissao(app, 'command.item.cancel')] }, async (request, reply) => {
    const { cervejariaId, controlaEstoque } = request.operacao;
    const user = getAuthUser(request);
    const { comandaId, itemId } = request.params as { comandaId: string; itemId: string };
    const body = cancelarItemSchema.parse(request.body ?? {});

    const result = await removeItemFromComandaOperacao({
      app,
      cervejariaId,
      comandaId,
      itemId,
      quantidade: body.quantidade,
      registradoPorId: user.sub,
      moduloControlaEstoque: controlaEstoque,
      user,
      motivo: body.motivo,
      tratamentoEstoque: body.tratamentoEstoque,
      idempotencyKey: body.idempotencyKey,
      quantidadeEsperada: body.quantidadeEsperada,
    });

    if ('error' in result) {
      const status = result.error === 'Item não encontrado' ? 404 : 409;
      return reply.status(status).send({ error: result.error });
    }

    return result.comanda;
  });

  app.patch('/:comandaId/itens/:itemId', { preHandler: [requirePermissaoQuantidadeItem(app)] }, async (request, reply) => {
    const { cervejariaId, temCozinha, temBar, controlaEstoque } = request.operacao;
    const user = getAuthUser(request);
    const { comandaId, itemId } = request.params as { comandaId: string; itemId: string };
    const body = itemQuantidadeSchema.parse(request.body);

    const result = await updateItemQuantidadeComandaOperacao({
      app,
      cervejariaId,
      comandaId,
      itemId,
      quantidade: body.quantidade,
      user: getAuthUser(request),
      registradoPorId: user.sub,
      moduloControlaEstoque: controlaEstoque,
      temCozinha: temCozinha || temBar,
    });

    if ('error' in result) {
      const status =
        result.error === 'Item não encontrado'
          ? 404
          : result.error === 'Informe uma quantidade válida'
            ? 400
            : (result.error?.includes('Estoque') ?? false)
              ? 400
              : 409;
      return reply.status(status).send({ error: result.error });
    }

    addActionFact(fraseQuantidadeItem({ nome: result.item.nome, de: result.item.quantidade, para: body.quantidade, comandaNumero: result.comanda.numero }));
    return result.comanda;
  });

  app.patch('/:id/desconto', { preHandler: [requirePermissao(app, 'discount.apply')] }, async (request, reply) => {
    const { cervejariaId } = request.operacao;
    const user = getAuthUser(request);
    const { id } = request.params as { id: string };
    const body = descontoSchema.parse(request.body);

    await assertPodeDarDescontoOperacao(user);

    const comanda = await prisma.comanda.findFirst({
      where: whereComandaOperacao(cervejariaId, { id }),
      include: INCLUDE_COMANDA_OPERACAO,
    });
    if (!comanda) return reply.status(404).send({ error: 'Comanda não encontrada' });
    if (comanda.status !== 'ABERTA') {
      return reply.status(409).send({ error: 'Só é possível alterar desconto em comanda aberta' });
    }
    if (comanda.tipo === 'AVULSA') {
      return reply.status(409).send({ error: 'Venda avulsa não permite desconto' });
    }

    const cozinhaAoLancar = request.operacao.cobrancaAoLancar;
    const subtotalEmCents = subtotalComandaEmCentavos(comanda, cozinhaAoLancar);
    const descontoEmCents = centavos(body.desconto);
    if (descontoEmCents > subtotalEmCents) {
      throw new DescontoInvalidoError('O desconto não pode ser maior que o subtotal da comanda');
    }

    const atualizada = await prisma.$transaction(async (tx) => {
      await lockComandaItemsInTx(tx, comanda.id);
      const comandaAtual = await tx.comanda.findFirst({
        where: whereComandaOperacao(cervejariaId, { id: comanda.id, status: 'ABERTA' }),
        include: { itens: true, pagamentos: true, pedidosOperacao: { include: { itensComanda: { include: { opcionais: true } } } } },
      });
      if (!comandaAtual) {
        throw Object.assign(new Error('Só é possível alterar desconto em comanda aberta'), { statusCode: 409 });
      }
      if (comandaAtual.tipo === 'AVULSA') {
        throw Object.assign(new Error('Venda avulsa não permite desconto'), { statusCode: 409 });
      }
      const subtotalAtualEmCents = subtotalComandaEmCentavos(comandaAtual, cozinhaAoLancar);
      if (descontoEmCents > subtotalAtualEmCents) {
        throw new DescontoInvalidoError('O desconto não pode ser maior que o subtotal da comanda');
      }
      // TAP-232: o desconto vale sobre o que falta; o que já foi pago escolhendo itens não volta.
      const pagoEmCents = comandaAtual.pagamentos.reduce((soma, pagamento) => soma + centavos(pagamento.valor), 0);
      if (pagoEmCents > 0 && descontoEmCents > subtotalAtualEmCents - pagoEmCents) {
        throw new DescontoInvalidoError(
          `Parte da conta já foi paga: o desconto pode ser no máximo R$ ${reais(Math.max(0, subtotalAtualEmCents - pagoEmCents)).toFixed(2).replace('.', ',')}`,
        );
      }
      await tx.comanda.update({
        where: { id: comanda.id },
        data: { desconto: body.desconto },
      });
      await recalcComandaTotalOperacao(tx, comanda.id, { cobrancaAoLancar: request.operacao.cobrancaAoLancar });
      return tx.comanda.findUniqueOrThrow({
        where: { id: comanda.id },
        include: INCLUDE_COMANDA_OPERACAO,
      });
    }, CAIXA_VENDA_TX);

    const resumoAtualizado = resumoComanda(atualizada, request.operacao.cobrancaAoLancar);
    notificarComandaOperacaoAtualizada(app, cervejariaId, comanda.id);
    void registrarTransacao({
      cervejariaId,
      tipo: 'COMANDA_DESCONTO_APLICADO',
      usuarioId: user.sub,
      comandaId: comanda.id,
      metadata: { desconto: body.desconto, subtotal: resumoAtualizado.subtotal },
      payload: resumoAtualizado,
    });

    return resumoAtualizado;
  });

  app.post('/:id/pagamentos', { preHandler: [requirePermissao(app, ['command.close', 'payment.receive'])] }, async (request, reply) => {
    const { cervejariaId } = request.operacao;
    const user = getAuthUser(request);
    const { id } = request.params as { id: string };
    const body = pagarSchema.parse(request.body);
    const chave = body.idempotencyKey;

    const comanda = await prisma.comanda.findFirst({
      where: whereComandaOperacao(cervejariaId, { id }),
      include: INCLUDE_COMANDA_OPERACAO,
    });
    if (!comanda) return reply.status(404).send({ error: 'Comanda não encontrada' });
    const responderRepeticao = async () => {
      const atual = await prisma.comanda.findUniqueOrThrow({ where: { id: comanda.id }, include: INCLUDE_COMANDA_OPERACAO });
      addActionFact(frasePagamentoRepetido(atual.numero));
      return reply.status(200).send(resumoComanda(atual, request.operacao.cobrancaAoLancar));
    };
    if (chave && await comandaDaChave(prisma, chave, cervejariaId, id)) return responderRepeticao();
    if (comanda.status !== 'ABERTA') {
      return reply.status(409).send({ error: 'Esta comanda já foi fechada' });
    }

    const resumo = resumoComanda(comanda, request.operacao.cobrancaAoLancar);
    if (comanda.itens.length === 0) {
      return reply.status(409).send({ error: 'Lance ao menos um item antes de cobrar' });
    }

    const estacaoPendente = estacaoBloqueiaFechamento(comanda.pedidosOperacao, request.operacao.effectiveSettings);
    if (estacaoPendente) {
      return reply.status(409).send({
        error: mensagemFechamentoBloqueado(estacaoPendente),
      });
    }

    if (body.cobrarPendencias) {
      if (body.deixarPendente) {
        return reply.status(400).send({ error: 'Não dá para cobrar a pendência e deixar a conta pendente ao mesmo tempo' });
      }
      if (!(await usuarioPode(user, 'debt.receive'))) {
        throw new DomainError('PERMISSAO_NEGADA', 403, 'Você não tem permissão para receber contas pendentes');
      }
      if (!comanda.clienteId) {
        return reply.status(400).send({ error: 'Associe o cliente à comanda para cobrar a conta pendente dele' });
      }
    }

    if (body.deixarPendente) {
      // TAP-232: fica pendente só o que falta (o que já foi pago escolhendo itens não entra).
      if (resumo.falta <= 0) {
        return reply.status(400).send({ error: 'Uma conta sem valor não pode ficar pendente' });
      }
      const cliente = comanda.clienteId
        ? await prisma.cliente.findFirst({
            where: { id: comanda.clienteId, cervejariaId, ativo: true, isSistema: false },
            select: { telefone: true },
          })
        : null;
      if (!cliente || !normalizePhone(cliente.telefone)) {
        return reply.status(400).send({
          error: 'Para deixar a conta pendente, associe um cliente cadastrado com telefone válido.',
        });
      }
      if (body.pagamentos.length > 0) {
        return reply.status(400).send({ error: 'Remova os pagamentos para deixar o valor integral pendente' });
      }
    }

    await assertCaixaAberto(cervejariaId, comanda.pontoVendaId!, comanda.diaOperacional!);

    // TAP-233: com a pendência junto, o pagamento cobre o que falta da comanda + o saldo das contas.
    const pendenciasVistas = body.cobrarPendencias && comanda.clienteId
      ? await listarPendenciasCliente(prisma, { cervejariaId, clienteId: comanda.clienteId, excluirComandaId: comanda.id })
      : [];
    if (body.cobrarPendencias) assertMesmasPendencias(body.cobrarPendencias.contaIds, pendenciasVistas);
    const partes = [centavos(resumo.falta), ...pendenciasVistas.map((conta) => conta.saldoCentavos)];
    const todosPagamentos = body.deixarPendente ? [] : resolverPagamentos(body.pagamentos, partes.reduce((soma, parte) => soma + parte, 0));
    const [pagamentos, ...pagamentosPendencias] = body.cobrarPendencias ? dividirPagamentos(todosPagamentos, partes) : [todosPagamentos];
    const valorPendencias = pendenciasVistas.reduce((soma, conta) => soma + conta.saldoCentavos, 0);

    let fechada;
    try {
      fechada = await prisma.$transaction(async (tx) => {
        await lockCaixaEmTx(tx, cervejariaId, comanda.pontoVendaId!, comanda.diaOperacional!);
        // Reenvio que esperou o lock do caixa: a primeira cobrança já fechou a comanda.
        if (chave && await comandaDaChave(tx, chave, cervejariaId, id)) return null;
        const sessao = await assertCaixaAberto(cervejariaId, comanda.pontoVendaId!, comanda.diaOperacional!, tx);
        assertCommandOccurrenceMatchesSession(comanda, sessao);
        if (chave) await registrarChave(tx, chave, cervejariaId, id);
        await fecharComandaOperacaoInTx(tx, {
          comanda,
          pagamentos,
          cervejariaId,
          usuarioId: user.sub,
          fechadaEm: new Date(),
          sessaoCaixaId: sessao.id,
          deixarPendente: body.deixarPendente,
          cobrancaAoLancar: request.operacao.cobrancaAoLancar,
        });

        if (body.cobrarPendencias && comanda.clienteId) {
          // Mesma trava do recebimento avulso de conta pendente; o saldo é relido dentro dela.
          for (const conta of pendenciasVistas) await lockComandaItemsInTx(tx, conta.comandaId);
          const atuais = await listarPendenciasCliente(tx, { cervejariaId, clienteId: comanda.clienteId, excluirComandaId: comanda.id });
          assertMesmasPendencias(body.cobrarPendencias.contaIds, atuais);
          for (const vista of pendenciasVistas) {
            const atual = atuais.find((conta) => conta.id === vista.id);
            if (!atual || atual.saldoCentavos !== vista.saldoCentavos) {
              throw new DomainError('PENDENCIA_MUDOU', 409, 'As contas pendentes do cliente mudaram. Atualize a comanda antes de cobrar.');
            }
          }
          const data = pendenciasVistas.flatMap((conta, i) => (pagamentosPendencias[i] ?? []).map((pagamento) => ({
            comandaId: conta.comandaId,
            contaReceberId: conta.id,
            sessaoCaixaId: sessao.id,
            forma: pagamento.forma,
            valor: pagamento.valor,
            valorRecebido: pagamento.valorRecebido ?? null,
            troco: pagamento.troco,
            registradoPorId: user.sub,
          })));
          await tx.pagamento.createMany({ data });
          await recalculateClienteStats(tx, comanda.clienteId);
        }

        return tx.comanda.findUniqueOrThrow({
          where: { id: comanda.id },
          include: INCLUDE_COMANDA_OPERACAO,
        });
      }, CAIXA_VENDA_TX);
    } catch (err) {
      if (await comandaDaChaveAposConflito(prisma, err, chave, cervejariaId, id)) return responderRepeticao();
      throw err;
    }
    if (!fechada) return responderRepeticao();

    if (pendenciasVistas.length > 0) {
      addActionFact(fraseCobrouPendencias({ comandaNumero: comanda.numero, quantidade: pendenciasVistas.length, valor: reais(valorPendencias) }));
      for (const [i, conta] of pendenciasVistas.entries()) {
        void registrarTransacao({
          cervejariaId,
          tipo: 'SALE_PAYMENT_RECORDED',
          usuarioId: user.sub,
          comandaId: conta.comandaId,
          entidadeTipo: 'ContaReceber',
          entidadeId: conta.id,
          metadata: {
            recebimentoContaPendente: true,
            cobradaJuntoComComandaId: comanda.id,
            contaReceberId: conta.id,
            pagamentos: pagamentosPendencias[i] ?? [],
            valorRecebido: reais(conta.saldoCentavos),
            saldoRestante: 0,
            pontoVendaId: comanda.pontoVendaId,
            classificacao: 'CAIXA',
          },
        });
      }
    }

    const resumoFechada = resumoComanda(fechada, request.operacao.cobrancaAoLancar);
    notificarComandaOperacaoAtualizada(app, cervejariaId, comanda.id);

    if (!body.deixarPendente) {
      void registrarTransacao({
        cervejariaId,
        tipo: 'SALE_PAYMENT_RECORDED',
        usuarioId: user.sub,
        comandaId: comanda.id,
        entidadeTipo: 'comanda',
        entidadeId: comanda.id,
        metadata: { operation: 'comanda.fechar', pagamentos, total: resumoFechada.total },
        payload: resumoFechada,
      });
    }

    return resumoFechada;
  });

  app.post('/:id/pagar-itens', { preHandler: [requirePermissao(app, 'payment.receive')] }, async (request, reply) => {
    const { cervejariaId, cobrancaAoLancar } = request.operacao;
    const user = getAuthUser(request);
    const { id } = request.params as { id: string };
    const body = pagarItensSchema.parse(request.body);
    const chave = body.idempotencyKey;

    const comanda = await prisma.comanda.findFirst({
      where: whereComandaOperacao(cervejariaId, { id }),
      include: INCLUDE_COMANDA_OPERACAO,
    });
    if (!comanda) return reply.status(404).send({ error: 'Comanda não encontrada' });
    const responderRepeticao = async () => {
      const atual = await prisma.comanda.findUniqueOrThrow({ where: { id: comanda.id }, include: INCLUDE_COMANDA_OPERACAO });
      addActionFact(frasePagamentoItensRepetido(atual.numero));
      return reply.status(200).send(resumoComanda(atual, cobrancaAoLancar));
    };
    if (await comandaDaChave(prisma, chave, cervejariaId, id)) return responderRepeticao();
    if (comanda.status !== 'ABERTA') {
      return reply.status(409).send({ error: 'Esta comanda já foi fechada' });
    }
    await assertCaixaAberto(cervejariaId, comanda.pontoVendaId!, comanda.diaOperacional!);

    let resultado;
    try {
      resultado = await prisma.$transaction(async (tx) => {
        await lockCaixaEmTx(tx, cervejariaId, comanda.pontoVendaId!, comanda.diaOperacional!);
        // Reenvio que esperou o lock: o primeiro pagamento já foi gravado.
        if (await comandaDaChave(tx, chave, cervejariaId, id)) return null;
        const sessao = await assertCaixaAberto(cervejariaId, comanda.pontoVendaId!, comanda.diaOperacional!, tx);
        await lockComandaItemsInTx(tx, id);
        const atual = await tx.comanda.findUniqueOrThrow({ where: { id }, include: INCLUDE_COMANDA_OPERACAO });
        if (atual.status !== 'ABERTA') throw new DomainError('COMANDA_FECHADA', 409, 'Esta comanda já foi fechada');
        assertCommandOccurrenceMatchesSession(atual, sessao);

        // A regra roda sobre a comanda relida dentro do lock: o que está na conta e o que já foi pago agora.
        const naConta = new Set(itensNaContaDaComanda({
          status: atual.status,
          cobrancaAoLancar,
          itensSemPedido: [],
          pedidos: atual.pedidosOperacao.map((pedido) => ({ status: pedido.status, itens: pedido.itensComanda })),
        }).map((item) => item.id));
        const { linhas, totalCentavos } = montarPagamentoParcial(
          body.itens,
          atual.pedidosOperacao.flatMap((pedido) => pedido.itensComanda).map((item) => ({
            id: item.id,
            nome: item.nome ?? 'Item',
            precoUnit: item.precoUnit,
            quantidade: item.quantidade,
            quantidadePaga: quantidadePagaDoItem(item),
            naConta: naConta.has(item.id),
          })),
        );
        assertCabeNoQueFalta(totalCentavos, centavos(resumoComanda(atual, cobrancaAoLancar).falta));
        const pagamentos = resolverPagamentos(body.pagamentos, totalCentavos);

        await registrarChave(tx, chave, cervejariaId, id);
        const parcial = await tx.pagamentoParcial.create({
          data: {
            comandaId: id,
            cervejariaId,
            sessaoCaixaId: sessao.id,
            valor: reais(totalCentavos),
            registradoPorId: user.sub,
            itens: {
              create: linhas.map((linha) => ({
                itemComandaId: linha.itemId,
                quantidade: linha.quantidade,
                valor: reais(linha.valorCentavos),
              })),
            },
          },
        });
        await tx.pagamento.createMany({
          data: pagamentos.map((pagamento) => ({
            comandaId: id,
            forma: pagamento.forma,
            valor: pagamento.valor,
            valorRecebido: pagamento.valorRecebido ?? null,
            troco: pagamento.troco,
            registradoPorId: user.sub,
            sessaoCaixaId: sessao.id,
            pagamentoParcialId: parcial.id,
          })),
        });
        const depois = await tx.comanda.findUniqueOrThrow({ where: { id }, include: INCLUDE_COMANDA_OPERACAO });
        return { comanda: depois, linhas, totalCentavos, pagamentos, pagamentoParcialId: parcial.id };
      }, CAIXA_VENDA_TX);
    } catch (err) {
      if (await comandaDaChaveAposConflito(prisma, err, chave, cervejariaId, id)) return responderRepeticao();
      throw err;
    }
    if (!resultado) return responderRepeticao();

    const resumo = resumoComanda(resultado.comanda, cobrancaAoLancar);
    addActionFact(fraseItensPagos({
      comandaNumero: resultado.comanda.numero,
      linhas: resultado.linhas,
      valor: reais(resultado.totalCentavos),
      falta: resumo.falta,
    }));
    notificarComandaOperacaoAtualizada(app, cervejariaId, id);
    void registrarTransacao({
      cervejariaId,
      tipo: 'SALE_PAYMENT_RECORDED',
      usuarioId: user.sub,
      comandaId: id,
      entidadeTipo: 'comanda',
      entidadeId: id,
      metadata: {
        operation: 'comanda.pagar_itens',
        pagamentoParcialId: resultado.pagamentoParcialId,
        pagamentos: resultado.pagamentos,
        itens: resultado.linhas.map((linha) => ({ nome: linha.nome, quantidade: linha.quantidade, valor: reais(linha.valorCentavos) })),
        valor: reais(resultado.totalCentavos),
        falta: resumo.falta,
      },
      payload: resumo,
    });

    return resumo;
  });

  app.post('/:id/cancelar', { preHandler: [requirePermissaoOuDono(app, 'command.cancel')] }, async (request, reply) => {
    const { cervejariaId, temCozinha, temBar, controlaEstoque } = request.operacao;
    const user = getAuthUser(request);
    const { id } = request.params as { id: string };

    const comanda = await prisma.comanda.findFirst({
      where: whereComandaOperacao(cervejariaId, { id }),
      include: INCLUDE_COMANDA_OPERACAO,
    });
    if (!comanda) return reply.status(404).send({ error: 'Comanda não encontrada' });
    if (comanda.status !== 'ABERTA') {
      return reply.status(409).send({ error: 'Esta comanda já foi fechada' });
    }
    if (comanda.pagamentos.length > 0) {
      return reply.status(409).send({ error: 'Comanda com pagamento registrado não pode ser cancelada' });
    }

    let pedidosAguardando = 0;
    const cancelada = await prisma.$transaction(async (tx) => {
      await inventoryService.reverseComanda(tx, {
        context: 'CAIXA',
        moduleEnabled: controlaEstoque,
        cervejariaId,
        comandaId: comanda.id,
        registradoPorId: user.sub,
      });

      // Sem isso a rodada continuaria na fila da cozinha de uma conta que nao existe mais.
      const pedidosParaCancelar = await tx.pedidoOperacao.findMany({
        where: { comandaId: comanda.id, status: { in: STATUS_NA_FILA } },
        select: { id: true },
      });
      await tx.pedidoOperacao.updateMany({
        where: { comandaId: comanda.id, status: { in: STATUS_NA_FILA } },
        data: { status: 'CANCELAMENTO_PENDENTE' },
      });
      pedidosAguardando = pedidosParaCancelar.length;
      if (pedidosParaCancelar.length) {
        await tx.pedidoOperacaoStatusHistorico.createMany({
          data: pedidosParaCancelar.map(({ id }) => ({ pedidoId: id, status: 'CANCELAMENTO_PENDENTE' })),
        });
      }

      return tx.comanda.update({
        where: { id: comanda.id },
        data: { status: 'CANCELADA', fechadaEm: new Date(), fechadoPorId: user.sub },
        include: INCLUDE_COMANDA_OPERACAO,
      });
    });

    registrarCancelamentoComanda({ comandaNumero: comanda.numero, pedidosAguardando });
    notificarComandaOperacaoAtualizada(app, cervejariaId, comanda.id);
    if (temCozinha || temBar) await notificarPedidosDaComanda(app, cervejariaId, comanda.id);

    const resumoCancelada = resumoComanda(cancelada, request.operacao.cobrancaAoLancar);
    void registrarTransacao({
      cervejariaId,
      tipo: 'COMANDA_CANCELADA',
      usuarioId: user.sub,
      comandaId: comanda.id,
      metadata: { identificador: comanda.identificador },
      payload: resumoCancelada,
    });

    return resumoCancelada;
  });
}
