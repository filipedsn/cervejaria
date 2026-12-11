import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { prisma } from '../../lib/prisma.js';
import { getAuthUser } from '../../types/auth.js';
import { DomainError } from '../../lib/domain-error.js';
import {
  criarPedidos,
  diaOperacional,
  CAIXA_VENDA_TX,
  resolverItens,
  resolverPagamentos,
  resumoComanda,
  totalEmCentavos,
  centavos,
  VendaInvalidaError,
} from '../../lib/operacao/venda.js';
import { EstoqueInvalidoError } from '../../lib/operacao/estoque.js';
import { escolhasComboSchema } from '../../lib/operacao/combo.js';
import { CaixaInvalidoError } from '../../lib/operacao/caixa.js';
import { notificarPedidoNovo } from '../../lib/operacao/cozinha.js';
import { assertCaixaAberto, lockCaixaEmTx } from '../../lib/operacao/caixa.js';
import { inventoryService } from '../../services/inventory-service.js';
import { registrarTransacao } from '../../lib/transacao-log.js';
import {
  fecharComandaOperacaoInTx,
  INCLUDE_COMANDA_OPERACAO,
  recalcComandaTotalOperacao,
} from '../../lib/operacao/comanda-adapter.js';
import { assertPodeDarDescontoOperacao, DescontoInvalidoError } from '../../lib/operacao/desconto.js';
import { cashOccurrenceContextEnabled } from '../../lib/operacao/contexto-ocorrencia.js';
import { requirePermissao } from '../../lib/operacao/permissoes.js';
import { addActionFact } from '../../lib/functional/action-scope.js';
import {
  comandaDaChave,
  comandaDaChaveAposConflito,
  fraseVendaRepetida,
  registrarChave,
} from '../../lib/operacao/idempotencia.js';

const vendaAvulsaSchema = z.object({
  pontoVendaId: z.string().min(1),
  clienteId: z.string().min(1).optional(),
  nomeCliente: z.string().trim().max(120).optional(),
  itens: z
    .array(
      z.object({
        produtoId: z.string().min(1),
        quantidade: z.number().int().positive().max(999),
        tapId: z.string().min(1).optional(),
        volumeMl: z.number().int().positive().optional(),
        paraViagem: z.boolean().default(false),
        observacao: z.string().trim().max(280).optional(),
        opcionais: z.array(z.object({ opcionalId: z.string().min(1), quantidade: z.number().int().positive().max(99).optional() })).optional(),
        escolhasCombo: escolhasComboSchema,
      }),
    )
    .min(1),
  pagamentos: z.array(
    z.object({
      forma: z.enum(['DINHEIRO', 'PIX', 'CARTAO_DEBITO', 'CARTAO_CREDITO']),
      valor: z.number().positive(),
      valorRecebido: z.number().positive().optional(),
    }),
  ),
  observacao: z.string().trim().max(280).optional(),
  paraViagem: z.boolean().default(false),
  desconto: z.number().min(0).optional(),
  ocorrenciaId: z.never().optional(),
  /** TAP-213: UUID por venda; reenviar a mesma venda devolve a já registrada em vez de cobrar de novo. */
  idempotencyKey: z.string().uuid().optional(),
});

export async function vendasOperacaoRoutes(app: FastifyInstance) {
  app.post('/', { preHandler: [requirePermissao(app, (request) => {
    const body = request.body as { desconto?: number } | null;
    return body?.desconto && body.desconto > 0
      ? ['command.operate', 'payment.receive', 'discount.apply']
      : ['command.operate', 'payment.receive'];
  })] }, async (request, reply) => {
    const { cervejariaId } = request.operacao;
    const responderRepeticao = async (comandaId: string) => {
      const registrada = await prisma.comanda.findUniqueOrThrow({ where: { id: comandaId }, include: INCLUDE_COMANDA_OPERACAO });
      addActionFact(fraseVendaRepetida(registrada.numero));
      return reply.status(200).send(resumoComanda(registrada, true));
    };
    let chave: string | undefined;
    try {
      const { temCozinha, temBar, controlaEstoque, tapsEnabled } = request.operacao;
      const canonicalPdv = request.operacao.effectiveSettings.source === 'CANONICAL_PDV';
      const user = getAuthUser(request);
      const body = vendaAvulsaSchema.parse(request.body);
      chave = body.idempotencyKey;
      const desconto = body.desconto ?? 0;
      const dia = diaOperacional();

      if (chave) {
        const anterior = await comandaDaChave(prisma, chave, cervejariaId);
        if (anterior) return responderRepeticao(anterior);
      }

      if (desconto > 0) {
        await assertPodeDarDescontoOperacao(user);
      }

      const venda = await prisma.$transaction(async (tx) => {
        const pontoVenda = await tx.pontoVenda.findFirst({
          where: { id: body.pontoVendaId, cervejariaId, ativo: true },
        });
        if (!pontoVenda) {
          throw new DomainError('PONTO_VENDA_NAO_ENCONTRADO', 404, 'Ponto de venda não encontrado');
        }

        await lockCaixaEmTx(tx, cervejariaId, body.pontoVendaId, dia);
        // Reenvio que esperou o lock do caixa: a primeira venda já foi gravada.
        const repetida = chave ? await comandaDaChave(tx, chave, cervejariaId) : null;
        if (repetida) return { kind: 'repetida' as const, comandaId: repetida };
        const sessao = await assertCaixaAberto(cervejariaId, body.pontoVendaId, dia, tx);
        const diaTurno = sessao.diaOperacional;
        const cliente = body.clienteId
          ? await tx.cliente.findFirst({
              where: { id: body.clienteId, cervejariaId, ativo: true, isSistema: false },
              select: { id: true },
            })
          : null;
        if (body.clienteId && !cliente) {
          throw new DomainError('CLIENTE_NAO_ENCONTRADO', 404, 'Cliente não encontrado');
        }
        const itens = await resolverItens(tx, cervejariaId, body.itens, { sessaoCaixaId: sessao.id, tapsEnabled });
        const subtotalEmCents = totalEmCentavos(itens);
        const descontoEmCents = centavos(desconto);

        if (descontoEmCents > subtotalEmCents) {
          throw new DescontoInvalidoError('O desconto não pode ser maior que o subtotal da comanda');
        }

        const devidoEmCents = Math.max(0, subtotalEmCents - descontoEmCents);
        const pagamentos = resolverPagamentos(body.pagamentos, devidoEmCents);
        const agora = new Date();

        const criada = await tx.comanda.create({
          data: {
            origem: 'CAIXA',
            pontoVendaId: body.pontoVendaId,
            ...(canonicalPdv ? { sessaoCaixaRealizacaoId: sessao.id } : {}),
            ...(cashOccurrenceContextEnabled() ? { ocorrenciaId: sessao.ocorrenciaId ?? null } : {}),
            tipo: 'AVULSA',
            identificador: body.nomeCliente || null,
            ...(cliente ? { clienteId: cliente.id } : {}),
            diaOperacional: diaTurno,
            abertaPorId: user.sub,
            status: 'ABERTA',
            total: 0,
            ...(desconto > 0 ? { desconto } : {}),
          },
        });
        if (chave) await registrarChave(tx, chave, cervejariaId, criada.id);

        const pedidosCriados = await criarPedidos(tx, {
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
        });

        for (const { pedido, itens: itensPedido } of pedidosCriados) await inventoryService.consumeSale(tx, {
          context: 'CAIXA', moduleEnabled: controlaEstoque, cervejariaId,
          pontoVendaId: body.pontoVendaId, pedidoId: pedido.id, registradoPorId: user.sub, items: itensPedido,
        });

        // Venda avulsa é paga e registrada imediatamente. Mesmo quando comandas
        // normais só cobram itens de cozinha após a entrega, este fluxo precisa
        // validar o pagamento pelo valor integral vendido.
        await recalcComandaTotalOperacao(tx, criada.id, { cobrancaAoLancar: true });

        const comandaCompleta = await tx.comanda.findUniqueOrThrow({
          where: { id: criada.id },
          include: INCLUDE_COMANDA_OPERACAO,
        });

        await fecharComandaOperacaoInTx(tx, {
          comanda: comandaCompleta,
          pagamentos,
          cervejariaId,
          usuarioId: user.sub,
          fechadaEm: agora,
          sessaoCaixaId: sessao.id,
          cobrancaAoLancar: true,
        });

        return {
          comanda: await tx.comanda.findUniqueOrThrow({
            where: { id: criada.id },
            include: INCLUDE_COMANDA_OPERACAO,
          }),
          pedidos: pedidosCriados.map((item) => item.pedido),
          kind: 'nova' as const,
        };
      }, CAIXA_VENDA_TX);

      if (venda.kind === 'repetida') return responderRepeticao(venda.comandaId);
      const { comanda, pedidos } = venda;

      if (temCozinha || temBar) for (const pedido of pedidos) await notificarPedidoNovo(app, cervejariaId, pedido);

      const res = resumoComanda(comanda, true);
      // Métricas de venda/comanda: só via recordComandaFechada em fecharComandaComPagamentos
      // (TAP-201). Não chamar recordVendaAvulsa aqui — duplicava counters.
      void registrarTransacao({
        cervejariaId,
        tipo: 'SALE_COMPLETED',
        usuarioId: user.sub,
        comandaId: comanda.id,
        metadata: {
          total: res.total,
          ...(res.desconto > 0 ? { desconto: res.desconto } : {}),
        },
        payload: res,
      });

      return reply.status(201).send(res);
    } catch (err) {
      const repetida = await comandaDaChaveAposConflito(prisma, err, chave, cervejariaId);
      if (repetida) return responderRepeticao(repetida);
      if (
        err instanceof VendaInvalidaError ||
        err instanceof EstoqueInvalidoError ||
        err instanceof CaixaInvalidoError ||
        err instanceof DescontoInvalidoError
      ) {
        return reply.status(err.statusCode).send({ error: err.message });
      }
      const statusCode = (err as { statusCode?: number }).statusCode;
      if (statusCode && statusCode >= 400 && statusCode < 500) {
        return reply.status(statusCode).send({ error: (err as Error).message });
      }
      throw err;
    }
  });
}
