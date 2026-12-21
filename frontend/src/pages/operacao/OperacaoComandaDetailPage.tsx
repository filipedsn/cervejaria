import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError, formatCurrency } from '../../lib/api';
import { formatPhone } from '../../lib/phone';
import { digitsOnly } from '../../lib/phone';
import { Modal } from '../../components/Modal';
import { Loading } from '../../components/Loading';
import { MobileActionBar } from '../../components/MobileActionBar';
import { IconChevronLeft, IconTrash, IconWhatsApp } from '../../components/NavIcons';
import { AdicionarItensOperacaoModal } from '../../components/operacao/AdicionarItensOperacaoModal';
import { CancelarQuantidadeModal } from '../../components/operacao/CancelarQuantidadeModal';
import { PagarItensModal, type PagamentoItensInput } from '../../components/operacao/PagarItensModal';
import { PaymentDiscountFields } from '../../components/checkout/PaymentDiscountFields';
import {
  PaymentFormModal,
  createDefaultPaymentForm,
  syncCoveringPaymentForm,
  toPaymentForma,
  type PaymentFormRow,
} from '../../components/PaymentFormModal';
import { chaveDoEnvio, concluirEnvio, envioFicouEmDuvida, recomecarEnvios } from '../../lib/chaves-de-envio';
import { formatCurrencyInputFromNumber, parseCurrencyInput } from '../../lib/currency';
import { PAYMENT_LABELS } from '../../types';
import { useAuth } from '../../contexts/AuthContext';
import { usePollInterval } from '../../hooks/usePollInterval';
import { useTrabalhoEmAndamento } from '../../hooks/useTrabalhoEmAndamento';
import { useOperacaoContexto } from '../../hooks/useOperacaoContexto';
import { connectSocket, getSocket } from '../../lib/socket';
import { useAtendimentoBalcao } from '../../hooks/useAtendimentoBalcao';
import { useAvisoDePedidoDeConta } from '../../hooks/usePedidoDeConta';
import { useAuditContext } from '../../hooks/useAuditContext';
import { comandaAuditContext } from '../../lib/audit-context';
import {
  intentAlterarQuantidadeItem,
  intentFecharComanda,
  intentLancarItens,
  intentRemoverItem,
} from '../../lib/audit-intents-comanda';
import { auditMutationMeta } from '../../lib/query-client';
import { atendimentoBalcaoDaComanda, resumoItensBalcao } from '../../lib/atendimento-balcao';
import { linkWhatsAppNumeroComanda, linkWhatsAppPedidoPronto, linkWhatsAppResumoConta, navegarParaWhatsApp } from '../../lib/whatsapp';
import {
  avisoPendenciasCliente,
  faltaPagarComanda,
  itensPagaveisDaComanda,
  isChopeOperacao,
  itemConfirmadoNaComanda,
  mapSaldosEstoque,
  nomeComVolume,
  pedidoVisivelNaComanda,
  pedidoVaiParaCozinha,
  ordenarPedidosPorSenhaDecrescente,
  podeAlterarQuantidadeItemComanda,
  podeRemoverItemComanda,
  podeIncrementarItemComanda,
  chaveLinhaCarrinho,
  podeIncrementarLinhaCarrinho,
  produtosOperacionaisUrl,
  rotuloComanda,
  rotuloStatusItemPedido,
  rotuloStatusPedidoResumo,
  resumirItensComanda,
  temPedidoCozinhaPendente,
  tempoDecorrido,
  cobrancaAoLancarDoContexto,
  estacaoBloqueiaFechamentoComanda,
  estacaoDoPedido,
  totalItensComanda,
  totalPendenteComanda,
  type CaixaResposta,
  type ComandaOperacao,
  type ProdutoOperacao,
  type LinhaCarrinho,
  type SaldoEstoque,
} from '../../lib/operacao';

function fingerprintItensLancamento(itens: LinhaCarrinho[]): string {
  return JSON.stringify(itens.map((linha) => ({
    produtoId: linha.produto.id,
    quantidade: linha.quantidade,
    tapId: linha.tapId ?? null,
    volumeMl: linha.volumeMl ?? null,
    paraViagem: linha.paraViagem ?? false,
    observacao: linha.observacao ?? null,
    opcionais: (linha.opcionais ?? []).map(({ opcionalId, quantidade }) => ({ opcionalId, quantidade })),
    escolhasCombo: linha.combo?.escolhas ?? null,
  })));
}

const ROTULOS_QUE_PEDEM_ACAO = new Set(['Na fila', 'Pronto para entregar', 'Solicitado', 'Pendente', 'Cancelamento solicitado', 'Cancelamento pendente']);

/** Situação curta do pedido ou do item: verde entregue, laranja espera alguém, cinza em andamento. */
function Situacao({ rotulo }: { rotulo: string }) {
  const cor = rotulo === 'Entregue' ? 'bg-success-soft text-success' : ROTULOS_QUE_PEDEM_ACAO.has(rotulo) ? 'bg-orange-soft text-orange-dark' : 'bg-surface-lighter text-ink-soft';
  return <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold ${cor}`}>{rotulo}</span>;
}

const BOTAO_WHATSAPP = 'inline-flex min-h-12 min-w-12 shrink-0 items-center justify-center rounded-[0.875rem] bg-success-soft text-success transition-colors hover:bg-success/20 disabled:cursor-not-allowed disabled:bg-surface-lighter disabled:text-ink-faint';

export function OperacaoComandaDetailPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { cervejaria, podeDarDescontoOperacao, canPermission } = useAuth();
  const { contexto, isResolved: contextoResolvido, isError: contextoErro } = useOperacaoContexto();
  const { getPendente, marcarAtendido } = useAtendimentoBalcao();
  const avisoWhatsAppStorageKey = `quiver:aviso-whatsapp:comanda:${id}`;
  const controlaEstoque = contexto.ativo && contexto.controlaEstoque;
  const [showAddItem, setShowAddItem] = useState(false);
  const [showPayment, setShowPayment] = useState(false);
  const [showReceipt, setShowReceipt] = useState(false);
  /** TAP-233: cobrar junto a conta pendente do cliente no fechamento (opcional). */
  const [cobrarPendencias, setCobrarPendencias] = useState(false);
  const [pendenciaRecebida, setPendenciaRecebida] = useState(0);
  const [visaoItens, setVisaoItens] = useState<'RESUMO' | 'PEDIDOS'>('PEDIDOS');
  const [closedComanda, setClosedComanda] = useState<ComandaOperacao | null>(null);
  const [paymentForm, setPaymentForm] = useState<PaymentFormRow[]>([{ forma: 'PIX', valor: '' }]);
  const [carrinho, setCarrinho] = useState<LinhaCarrinho[]>([]);
  const [descontoInput, setDescontoInput] = useState('');
  const [erro, setErro] = useState('');
  const [itensAdicionadosMessage, setItensAdicionadosMessage] = useState('');
  // TAP-225: itens no carrinho ou cobrança aberta seguram a atualização do app.
  useTrabalhoEmAndamento(carrinho.length > 0 || showAddItem || showPayment);
  const [itemParaCancelar, setItemParaCancelar] = useState<{ id: string; nome: string; quantidade: number; precoUnit: number; entregue: boolean; controlaEstoque: boolean; idempotencyKey: string } | null>(null);
  const [pedidoWhatsAppAbertoId, setPedidoWhatsAppAbertoId] = useState<string | null>(() =>
    window.sessionStorage.getItem(avisoWhatsAppStorageKey),
  );
  const removalRequests = useRef(new Set<string>());
  /** TAP-213 e TAP-232: reenviar o mesmo lançamento ou a mesma cobrança não grava de novo. */
  const envio = { lancar: `comanda:${id}:lancar`, cobrar: `comanda:${id}:cobrar`, pagarItens: `comanda:${id}:pagar-itens` };
  const [showPagarItens, setShowPagarItens] = useState(false);
  const poll30 = usePollInterval(30_000);
  const poll15 = usePollInterval(15_000);

  useEffect(() => {
    if (!itensAdicionadosMessage) return;
    const timeoutId = window.setTimeout(() => setItensAdicionadosMessage(''), 5_000);
    return () => window.clearTimeout(timeoutId);
  }, [itensAdicionadosMessage]);

  const { data: comanda, isLoading, dataUpdatedAt: comandaAtualizadaEm } = useQuery({
    queryKey: ['operacao-comanda', id],
    queryFn: () => api.get<ComandaOperacao>(`/api/operacao/comandas/${id}`),
  });
  useAvisoDePedidoDeConta(comanda);
  // O que falta servir no balcão vem dos dados da comanda, não só do aviso em tempo
  // real: um pedido do portal que chegou com esta tela fechada também aparece aqui.
  const atendimentoPendente = comanda ? atendimentoBalcaoDaComanda(comanda) : null;
  const avisoLocal = id ? getPendente(id) : null;
  useEffect(() => {
    if (!id || !comanda || atendimentoPendente || !avisoLocal) return;
    if ((avisoLocal.registradoEm ?? 0) < comandaAtualizadaEm) marcarAtendido(id);
  }, [id, comanda, atendimentoPendente, avisoLocal, comandaAtualizadaEm, marcarAtendido]);

  useAuditContext({
    tela: 'operacao.comanda.detail',
    ...comandaAuditContext(
      comanda ? { ...comanda, itensQtd: totalItensComanda(comanda) } : null,
      id,
    ),
  });
  const auditBase = { feature: 'operacao.comanda.detail', entityType: 'comanda', entityId: id };

  const caixaQuery = useQuery({
    queryKey: ['operacao-caixa', comanda?.pontoVendaId],
    queryFn: () => api.get<CaixaResposta>(`/api/operacao/caixa?pontoVendaId=${comanda!.pontoVendaId}`),
    enabled: Boolean(comanda?.pontoVendaId),
    refetchInterval: poll30,
  });
  const caixaData = caixaQuery.data;
  const { data: produtos } = useQuery({
    queryKey: ['operacao-produtos-operacionais', comanda?.pontoVendaId, caixaData?.sessao?.id],
    queryFn: () =>
      api.get<ProdutoOperacao[]>(produtosOperacionaisUrl(comanda!.pontoVendaId)),
    enabled: Boolean(comanda?.pontoVendaId && caixaData?.sessao?.id),
  });


  const caixaAberto = caixaData?.sessao?.status === 'ABERTO';
  const podeReceber = canPermission('payment.receive');
  const podeOperarComanda = canPermission('command.operate');
  const podeCancelarComanda = canPermission('command.cancel');
  const podeCancelarItem = canPermission('command.item.cancel');
  const podeCancelarItemEntregue = podeCancelarItem && canPermission('command.item.cancel.delivered');
  const podeFecharComanda = canPermission('command.close');

  // Quantidades só com inventory.read; sem ela, vale o aviso de esgotado que vem no produto.
  const acompanhaSaldo = controlaEstoque && canPermission('inventory.read');
  const { data: estoqueData } = useQuery({
    queryKey: ['operacao-estoque', comanda?.pontoVendaId],
    queryFn: () => api.get<SaldoEstoque[]>(`/api/operacao/estoque?pontoVendaId=${comanda!.pontoVendaId}`),
    enabled: Boolean(comanda?.pontoVendaId) && acompanhaSaldo && (showAddItem || comanda?.status === 'ABERTA'),
    refetchInterval: showAddItem ? poll15 : false,
  });

  const saldos = useMemo(
    () => (estoqueData ? mapSaldosEstoque(estoqueData) : undefined),
    [estoqueData],
  );

  const produtoPorId = useMemo(
    () => new Map((produtos ?? []).map((produto) => [produto.id, produto])),
    [produtos],
  );

  const resumoItens = useMemo(
    () => (comanda && contextoResolvido && !contextoErro
      ? resumirItensComanda(comanda, cobrancaAoLancarDoContexto(contexto))
      : []),
    [comanda, contexto.kitchenItemsChargeAtLaunch, contexto.barItemsChargeAtLaunch, contextoResolvido, contextoErro],
  );
  const resumoConfiguracaoCarregada = contextoResolvido && !contextoErro;

  const enviarResumoContaWhatsApp = () => {
    if (!comanda?.cliente?.telefone || !resumoConfiguracaoCarregada) return;
    const url = linkWhatsAppResumoConta({
      telefone: comanda.cliente.telefone,
      clienteNome: comanda.cliente.nome,
      nomeEmpresa: cervejaria?.nome ?? 'nossa empresa',
      identificacaoComanda: rotuloComanda(comanda),
      itens: resumoItens.map((item) => ({
        nome: item.nome,
        quantidade: item.quantidade,
        total: formatCurrency(item.total),
      })),
      subtotal: formatCurrency(comanda.subtotal),
      desconto: comanda.desconto > 0 ? formatCurrency(comanda.desconto) : null,
      total: formatCurrency(comanda.total),
      valorEmPreparo: comanda.valorEmAberto > 0 ? formatCurrency(comanda.valorEmAberto) : null,
    });
    if (url) navegarParaWhatsApp(url);
  };

  const enviarNumeroComandaWhatsApp = () => {
    if (!comanda?.cliente?.telefone) return;
    const url = linkWhatsAppNumeroComanda({
      telefone: comanda.cliente.telefone,
      clienteNome: comanda.cliente.nome,
      nomeEmpresa: cervejaria?.nome ?? 'nossa empresa',
      numeroComanda: comanda.numero,
    });
    if (url) navegarParaWhatsApp(url);
  };

  const invalidar = () => {
    queryClient.invalidateQueries({ queryKey: ['operacao-comanda', id] });
    queryClient.invalidateQueries({ queryKey: ['operacao-comandas'] });
  };

  const resolverSolicitacao = useMutation({
    mutationFn: () => api.delete(`/api/operacao/comandas/${id}/solicitacao-pagamento`, {}),
    meta: auditMutationMeta({
      ...auditBase,
      operation: 'comanda.pagamento.solicitacao.resolver',
      intent: () => ({ summary: 'Dispensar o pedido de conta feito pelo cliente' }),
    }),
    onSuccess: invalidar,
  });

  const confirmarAtendimentoBalcao = useMutation({
    mutationFn: (pedidoIds: string[]) =>
      api.post<{ atendidos: string[] }>(`/api/operacao/comandas/${id}/atendimento-balcao`, { pedidoIds }),
    meta: auditMutationMeta<string[]>({
      ...auditBase,
      operation: 'comanda.balcao.atender',
      intent: (pedidoIds) => {
        const senhas = (comanda?.pedidos ?? []).filter((p) => pedidoIds.includes(p.id)).map((p) => p.numero);
        return {
          summary: `Confirmar que o balcão serviu ${senhas.length > 0 ? `as senhas ${senhas.join(', ')}` : `${pedidoIds.length} pedido(s)`}`,
          pedidosQtd: pedidoIds.length,
          senhas: senhas.join(','),
        };
      },
    }),
    onSuccess: () => {
      if (id) marcarAtendido(id);
      setErro('');
      invalidar();
    },
    onError: (error) => {
      setErro(
        error instanceof ApiError
          ? error.message
          : 'Não foi possível confirmar o atendimento do balcão. Atualize a página e tente de novo.',
      );
    },
  });

  useEffect(() => {
    if (!cervejaria) return;

    connectSocket(cervejaria.id);
    const socket = getSocket();

    const onComandaAtualizada = (payload: { comandaId?: string }) => {
      if (payload?.comandaId === id) invalidar();
    };
    const onPedidoAtualizado = (payload: { comanda?: { id?: string } }) => {
      if (payload?.comanda?.id === id) invalidar();
    };
    const onSocketConnected = () => invalidar();

    const onAtendimento = (payload: { comandaId?: string }) => {
      if (payload?.comandaId === id) invalidar();
    };

    socket.on('operacao:comanda-atualizada', onComandaAtualizada);
    socket.on('operacao:pedido-atualizado', onPedidoAtualizado);
    socket.on('operacao:atendimento-pedido', onAtendimento);
    socket.on('connect', onSocketConnected);

    return () => {
      socket.off('operacao:comanda-atualizada', onComandaAtualizada);
      socket.off('operacao:pedido-atualizado', onPedidoAtualizado);
      socket.off('operacao:atendimento-pedido', onAtendimento);
      socket.off('connect', onSocketConnected);
    };
  }, [cervejaria?.id, id, queryClient]);

  useEffect(() => {
    if (!showPayment || !comanda) return;
    // TAP-232: o que já foi pago escolhendo itens sai do valor do fechamento.
    const pendencia = cobrarPendencias ? comanda.pendenciasCliente?.saldo ?? 0 : 0;
    const total = Math.max(0, comanda.subtotal - parseCurrencyInput(descontoInput) - (comanda.pago ?? 0)) + pendencia;
    setPaymentForm((prev) => syncCoveringPaymentForm(prev, total));
  }, [descontoInput, showPayment, comanda?.subtotal, comanda?.pago, cobrarPendencias, comanda?.pendenciasCliente?.saldo]);

  const adicionar = (produto: ProdutoOperacao, configuracao?: { quantidade?: number; tapId?: string; volumeMl?: number; precoUnit?: number; paraViagem?: boolean; observacao?: string; opcionais?: LinhaCarrinho['opcionais']; combo?: LinhaCarrinho['combo'] }) => {
    setCarrinho((atual) => {
      const chave = chaveLinhaCarrinho(produto.id, configuracao);
      const existente = atual.find((linha) => chaveLinhaCarrinho(linha.produto.id, linha) === chave);
      const quantidadeAtual = existente?.quantidade ?? 0;
      const litrosJaNoCarrinho = atual.filter((linha) => linha.produto.id === produto.id && isChopeOperacao(linha.produto)).reduce((total, linha) => total + ((linha.volumeMl ?? 0) * linha.quantidade) / 1000, 0);
      const consumoChope = isChopeOperacao(produto) && configuracao?.volumeMl
        ? { volumeMl: configuracao.volumeMl, quantidadeAdicionar: configuracao.quantidade ?? 1, litrosJaNoCarrinho }
        : undefined;
      if (!podeIncrementarLinhaCarrinho(produto, quantidadeAtual, saldos, acompanhaSaldo, consumoChope)) {
        return atual;
      }
      if (!existente) return [...atual, { produto, quantidade: configuracao?.quantidade ?? 1, tapId: configuracao?.tapId, volumeMl: configuracao?.volumeMl, precoUnit: configuracao?.precoUnit, paraViagem: configuracao?.paraViagem, observacao: configuracao?.observacao, opcionais: configuracao?.opcionais, combo: configuracao?.combo }];
      return atual.map((linha) =>
        chaveLinhaCarrinho(linha.produto.id, linha) === chave ? { ...linha, quantidade: linha.quantidade + (configuracao?.quantidade ?? 1) } : linha,
      );
    });
  };

  const alterarQuantidade = (chave: string, delta: number) => {
    setCarrinho((atual) =>
      atual
        .map((linha) => {
          if (chaveLinhaCarrinho(linha.produto.id, linha) !== chave) return linha;
          const novaQuantidade = linha.quantidade + delta;
          if (
            delta > 0 &&
            !podeIncrementarLinhaCarrinho(
              linha.produto,
              linha.quantidade,
              saldos,
              acompanhaSaldo,
              isChopeOperacao(linha.produto) && linha.volumeMl
                ? { volumeMl: linha.volumeMl, litrosJaNoCarrinho: atual.filter((item) => item.produto.id === linha.produto.id && isChopeOperacao(item.produto)).reduce((total, item) => total + ((item.volumeMl ?? 0) * item.quantidade) / 1000, 0) }
                : undefined,
            )
          ) {
            return linha;
          }
          return { ...linha, quantidade: novaQuantidade };
        })
        .filter((linha) => linha.quantidade > 0),
    );
  };

  const atualizarDisponibilidade = (pontoVendaId: string) => {
    queryClient.invalidateQueries({ queryKey: ['operacao-estoque', pontoVendaId] });
    if (controlaEstoque && !acompanhaSaldo) queryClient.invalidateQueries({ queryKey: ['operacao-produtos-operacionais', pontoVendaId] });
  };

  const lancarItens = useMutation({
    mutationFn: ({ itens, idempotencyKey }: { itens: LinhaCarrinho[]; idempotencyKey: string; limparCarrinho: boolean }) =>
      api.post<ComandaOperacao>(`/api/operacao/comandas/${id}/pedidos`, {
        idempotencyKey,
        itens: itens.map((linha) => ({
          produtoId: linha.produto.id,
          quantidade: linha.quantidade,
          tapId: linha.tapId,
          volumeMl: linha.volumeMl,
          paraViagem: linha.paraViagem ?? false,
          observacao: linha.observacao,
          opcionais: linha.opcionais?.map(({ opcionalId, quantidade }) => ({ opcionalId, quantidade })),
          escolhasCombo: linha.combo?.escolhas,
        })),
      }),
    meta: auditMutationMeta<{ itens: LinhaCarrinho[]; idempotencyKey: string; limparCarrinho: boolean }>({
      ...auditBase,
      operation: 'comanda.itens.incluir',
      intent: ({ itens, idempotencyKey }) => ({ ...intentLancarItens(itens), idempotencyKey }),
    }),
    onSuccess: (_resultado, variaveis) => {
      concluirEnvio(envio.lancar, fingerprintItensLancamento(variaveis.itens));
      invalidar();
      if (comanda?.pontoVendaId) {
        atualizarDisponibilidade(comanda.pontoVendaId);
      }
      if (variaveis.limparCarrinho) setCarrinho([]);
      setErro('');
      setItensAdicionadosMessage('Itens lançados. Selecione os próximos itens.');
    },
    onError: (err, variaveis) => {
      // Pode ter gravado: a comanda atualizada mostra se os itens entraram.
      if (envioFicouEmDuvida(envio.lancar, fingerprintItensLancamento(variaveis.itens), err)) invalidar();
      setItensAdicionadosMessage('');
      if (comanda?.pontoVendaId) {
        atualizarDisponibilidade(comanda.pontoVendaId);
      }
      setErro(err instanceof ApiError ? err.message : 'Não foi possível lançar os itens');
    },
  });

  const lancarItensComChave = (itens: LinhaCarrinho[], limparCarrinho = false) => {
    const idempotencyKey = chaveDoEnvio(envio.lancar, fingerprintItensLancamento(itens));
    lancarItens.mutate({ itens, idempotencyKey, limparCarrinho });
  };

  const fecharAdicionarItens = () => {
    if (lancarItens.isPending) return;
    setCarrinho([]);
    setShowAddItem(false);
    setErro('');
    setItensAdicionadosMessage('');
  };

  const invalidarEstoque = () => {
    if (comanda?.pontoVendaId) {
      queryClient.invalidateQueries({ queryKey: ['operacao-estoque', comanda.pontoVendaId] });
    }
  };

  const marcarClienteAvisado = useMutation({
    mutationFn: (pedidoId: string) =>
      api.patch<{ clienteAvisadoEm: string }>(
        `/api/operacao/comandas/${id}/pedidos/${pedidoId}/cliente-avisado`,
        {},
      ),
    meta: auditMutationMeta<string>({
      ...auditBase,
      operation: 'comanda.pedido.cliente_avisado',
      intent: (pedidoId) => {
        const senha = comanda?.pedidos.find((p) => p.id === pedidoId)?.numero;
        return { summary: `Marcar cliente avisado pelo WhatsApp${senha ? ` da senha ${senha}` : ''}`, pedidoId, senha };
      },
    }),
    onSuccess: () => {
      window.sessionStorage.removeItem(avisoWhatsAppStorageKey);
      setPedidoWhatsAppAbertoId(null);
      invalidar();
    },
    onError: (cause) => setErro(cause instanceof ApiError ? cause.message : 'Não foi possível atualizar o aviso.'),
  });

  const removerItem = useMutation({
    mutationFn: (params: { itemId: string; quantidade?: number; delivered?: { motivo: string; tratamentoEstoque: 'ERRO_LANCAMENTO' | 'PREPARADO_ENTREGUE_OU_PERDIDO'; quantidadeEsperada: number; idempotencyKey: string } }) =>
      api.delete<ComandaOperacao>(`/api/operacao/comandas/${id}/itens/${params.itemId}`, params.delivered
        ? { quantidade: params.quantidade, ...params.delivered }
        : params.quantidade ? { quantidade: params.quantidade } : undefined),
    meta: auditMutationMeta<Parameters<typeof intentRemoverItem>[1]>({
      ...auditBase,
      operation: 'comanda.item.remover',
      intent: (params) => intentRemoverItem(comanda, params),
    }),
    onSuccess: (atualizada) => {
      queryClient.setQueryData(['operacao-comanda', id], atualizada);
      queryClient.invalidateQueries({ queryKey: ['operacao-comandas'] });
      invalidarEstoque();
      setItemParaCancelar(null);
      setErro('');
    },
    onError: (err) => {
      invalidarEstoque();
      setErro(err instanceof ApiError ? err.message : 'Não foi possível remover o item');
    },
  });

  const enviarRemocaoItem = (params: { itemId: string; quantidade?: number; delivered?: { motivo: string; tratamentoEstoque: 'ERRO_LANCAMENTO' | 'PREPARADO_ENTREGUE_OU_PERDIDO'; quantidadeEsperada: number; idempotencyKey: string } }) => {
    if (removalRequests.current.has(params.itemId)) return;
    removalRequests.current.add(params.itemId);
    removerItem.mutate(params, {
      onSettled: (_data, error) => {
        if (error) {
          removalRequests.current.delete(params.itemId);
          return;
        }
        window.setTimeout(() => removalRequests.current.delete(params.itemId), 400);
      },
    });
  };

  const alterarQuantidadeItem = useMutation({
    mutationFn: ({ itemId, quantidade }: { itemId: string; quantidade: number }) =>
      api.patch<ComandaOperacao>(`/api/operacao/comandas/${id}/itens/${itemId}`, { quantidade }),
    meta: auditMutationMeta<{ itemId: string; quantidade: number }>({
      ...auditBase,
      operation: 'comanda.item.quantidade',
      intent: (params) => intentAlterarQuantidadeItem(comanda, params),
    }),
    onSuccess: (atualizada) => {
      queryClient.setQueryData(['operacao-comanda', id], atualizada);
      queryClient.invalidateQueries({ queryKey: ['operacao-comandas'] });
      invalidarEstoque();
      setErro('');
    },
    onError: (err) => {
      invalidarEstoque();
      setErro(err instanceof ApiError ? err.message : 'Não foi possível alterar o item');
    },
  });

  const itemEmEdicao = removerItem.isPending || alterarQuantidadeItem.isPending;

  const fechar = useMutation({
    mutationFn: async ({
      pagamentos,
      desconto,
      descontoAnterior,
      aplicarDesconto,
      deixarPendente,
      pendenciaContaIds,
    }: {
      pagamentos: { forma: 'DINHEIRO' | 'PIX' | 'CARTAO_DEBITO' | 'CARTAO_CREDITO'; valor: number }[];
      desconto: number;
      descontoAnterior: number;
      aplicarDesconto: boolean;
      deixarPendente: boolean;
      pendenciaContaIds?: string[];
      pendenciaCobrada?: number;
    }) => {
      if (aplicarDesconto && desconto !== descontoAnterior) {
        await api.patch<ComandaOperacao>(`/api/operacao/comandas/${id}/desconto`, { desconto });
      }
      // Receber e deixar pendente são pedidos diferentes: um não pode ser respondido como repetição do outro.
      const idempotencyKey = chaveDoEnvio(envio.cobrar, deixarPendente ? 'pendente' : 'receber');
      return api.post<ComandaOperacao>(`/api/operacao/comandas/${id}/pagamentos`, {
        pagamentos,
        deixarPendente,
        idempotencyKey,
        ...(pendenciaContaIds?.length ? { cobrarPendencias: { contaIds: pendenciaContaIds } } : {}),
      });
    },
    meta: auditMutationMeta<Parameters<typeof intentFecharComanda>[0]>({
      ...auditBase,
      operation: 'comanda.fechar',
      intent: (params) => intentFecharComanda(params),
    }),
    onSuccess: (data, variables) => {
      concluirEnvio(envio.cobrar, variables.deixarPendente ? 'pendente' : 'receber');
      setShowPayment(false);
      setPendenciaRecebida(variables.pendenciaCobrada ?? 0);
      setClosedComanda(data);
      setShowReceipt(true);
      invalidar();
    },
    onError: (err, variables) => {
      envioFicouEmDuvida(envio.cobrar, variables.deixarPendente ? 'pendente' : 'receber', err);
      setErro(err instanceof ApiError ? err.message : 'Não foi possível fechar a comanda');
    },
  });

  const pagarItens = useMutation({
    mutationFn: (input: PagamentoItensInput) => {
      const idempotencyKey = chaveDoEnvio(envio.pagarItens, JSON.stringify(input));
      return api.post<ComandaOperacao>(`/api/operacao/comandas/${id}/pagar-itens`, { ...input, idempotencyKey });
    },
    meta: auditMutationMeta<PagamentoItensInput>({
      ...auditBase,
      operation: 'comanda.pagar_itens',
      intent: (input) => ({
        summary: `Pagar ${input.itens.reduce((soma, item) => soma + item.quantidade, 0)} item(ns) · ${formatCurrency(input.pagamentos.reduce((soma, p) => soma + p.valor, 0))}`,
      }),
    }),
    onSuccess: (_comanda, input) => {
      concluirEnvio(envio.pagarItens, JSON.stringify(input));
      setShowPagarItens(false);
      setErro('');
      invalidar();
    },
    onError: (err, input) => {
      // Pode ter gravado: a lista atualizada mostra o que já está pago.
      if (envioFicouEmDuvida(envio.pagarItens, JSON.stringify(input), err)) invalidar();
      setErro(err instanceof ApiError ? err.message : 'Não foi possível registrar o pagamento dos itens');
    },
  });

  const cancelar = useMutation({
    mutationFn: () => api.post<ComandaOperacao>(`/api/operacao/comandas/${id}/cancelar`),
    meta: auditMutationMeta({
      ...auditBase,
      operation: 'comanda.cancelar',
      intent: () => ({
        summary: `Encerrar a comanda sem cobrança${comanda ? ` (subtotal ${formatCurrency(comanda.subtotal)})` : ''}`,
      }),
    }),
    onSuccess: () => {
      invalidar();
      navigate('/operacao/comandas');
    },
    onError: (err) => setErro(err instanceof ApiError ? err.message : 'Não foi possível encerrar a comanda'),
  });

  const abrirNova = useMutation({
    mutationFn: () => {
      if (!comanda || comanda.tipo === 'AVULSA') throw new Error('Comanda inválida');
      return api.post<ComandaOperacao>('/api/operacao/comandas', {
        pontoVendaId: comanda.pontoVendaId,
        tipo: comanda.tipo,
        identificador: comanda.identificador,
        itens: [],
      });
    },
    meta: auditMutationMeta({
      ...auditBase,
      operation: 'comanda.abrir_nova',
      intent: () => ({
        summary: `Abrir nova comanda para ${comanda ? rotuloComanda(comanda) || comanda.tipo : 'o mesmo local'}`,
        comandaTipo: comanda?.tipo,
        identificador: comanda?.identificador,
      }),
    }),
    onSuccess: (nova) => {
      invalidar();
      navigate(`/operacao/comandas/${nova.id}`);
    },
    onError: (err) => {
      if (err instanceof ApiError && err.status === 409 && typeof err.body?.comandaId === 'string') {
        navigate(`/operacao/comandas/${err.body.comandaId}`);
        return;
      }
      setErro(err instanceof ApiError ? err.message : 'Não foi possível abrir nova comanda');
    },
  });

  const openPayment = () => {
    if (!comanda) return;
    setDescontoInput(formatCurrencyInputFromNumber(comanda.desconto ?? 0));
    setCobrarPendencias(false);
    const total = faltaPagarComanda(comanda);
    setPaymentForm(createDefaultPaymentForm(total));
    recomecarEnvios(envio.cobrar, comandaAtualizadaEm);
    setShowPayment(true);
    setErro('');
  };

  const handleClose = (deixarPendente = false) => {
    if (!comanda) return;
    const desconto = parseCurrencyInput(descontoInput);
    const podeAplicarDesconto = canPermission('discount.apply') && podeDarDescontoOperacao;
    if (podeAplicarDesconto && desconto > comanda.subtotal) {
      setErro('O desconto não pode ser maior que o subtotal da comanda');
      return;
    }
    const pagoAntes = comanda.pago ?? 0;
    if (podeAplicarDesconto && pagoAntes > 0 && desconto > comanda.subtotal - pagoAntes) {
      setErro(`Parte da conta já foi paga: o desconto pode ser no máximo ${formatCurrency(Math.max(0, comanda.subtotal - pagoAntes))}`);
      return;
    }
    const pagamentos = paymentForm.map((p) => ({
      forma: toPaymentForma(p),
      valor: parseCurrencyInput(p.valor),
    }));
    const pendencias = !deixarPendente && cobrarPendencias ? comanda.pendenciasCliente : undefined;
    fechar.mutate({
      pagamentos: deixarPendente ? [] : pagamentos,
      desconto,
      descontoAnterior: comanda.desconto ?? 0,
      aplicarDesconto: podeAplicarDesconto,
      deixarPendente,
      pendenciaContaIds: pendencias?.contas.map((conta) => conta.id),
      pendenciaCobrada: pendencias?.saldo,
    });
  };

  if (isLoading) return <Loading />;
  if (!comanda) return <p className="text-ink-faint text-center py-10">Comanda não encontrada.</p>;

  const aberta = comanda.status === 'ABERTA';
  const cancelada = comanda.status === 'CANCELADA';
  const totalItens = totalItensComanda(comanda);
  const temItens = totalItens > 0;
  const cozinhaPendente = temPedidoCozinhaPendente(comanda);
  const configuracaoFechamentoCarregada = contextoResolvido && !contextoErro;
  // Cada estação tem a própria regra: basta uma delas bloquear para impedir o fechamento.
  const estacaoBloqueio = estacaoBloqueiaFechamentoComanda(comanda, contexto);
  const permitirFecharComCozinhaPendente = configuracaoFechamentoCarregada && estacaoBloqueio === null;
  const origemBloqueio = estacaoBloqueio === 'BAR' ? 'do bar' : 'da cozinha';
  const pendenteNaCozinha = temPedidoCozinhaPendente(comanda, 'COZINHA');
  const pendenteNoBar = temPedidoCozinhaPendente(comanda, 'BAR');
  const ondePendente = pendenteNaCozinha && pendenteNoBar ? 'na cozinha e no bar' : pendenteNoBar ? 'no bar' : 'na cozinha';
  const podeFechar = aberta && temItens && (!cozinhaPendente || permitirFecharComCozinhaPendente);
  const hasActionBar = aberta || !aberta;
  const podeAplicarDesconto = canPermission('discount.apply') && podeDarDescontoOperacao;
  const descontoValor = parseCurrencyInput(descontoInput);
  const totalComDesconto = Math.max(0, comanda.subtotal - descontoValor);
  const pagoParcial = comanda.pago ?? 0;
  // Total e botões numa linha só, para sobrar tela no celular. Com texto a mais (pago em parte, sem consumo, espera), são duas.
  const barraEmUmaLinha = temItens && pagoParcial <= 0 && (!cozinhaPendente || permitirFecharComCozinhaPendente);
  // TAP-232: o fechamento cobra o que falta; o que foi pago escolhendo itens já está no caixa.
  const avisoPendencia = aberta ? avisoPendenciasCliente(comanda.pendenciasCliente, formatCurrency) : null;
  const podeCobrarPendencia = Boolean(avisoPendencia) && canPermission('debt.receive');
  const pendenciaNoFechamento = podeCobrarPendencia && cobrarPendencias ? comanda.pendenciasCliente?.saldo ?? 0 : 0;
  const totalAPagar = Math.max(0, totalComDesconto - pagoParcial) + pendenciaNoFechamento;
  const totalParcialComanda = comanda.total;
  const faltaPagar = faltaPagarComanda(comanda);
  const itensPagaveis = aberta ? itensPagaveisDaComanda(comanda, cobrancaAoLancarDoContexto(contexto)) : [];
  const totalPendenteCozinha = totalPendenteComanda(comanda, cobrancaAoLancarDoContexto(contexto), 'COZINHA');
  const totalPendenteBar = totalPendenteComanda(comanda, cobrancaAoLancarDoContexto(contexto), 'BAR');
  const clienteElegivelParaPendente = Boolean(
    comanda.cliente?.id && comanda.cliente.telefone && digitsOnly(comanda.cliente.telefone).length >= 10,
  );

  const paymentHeaderExtra = (
    <div className="space-y-3">
      {erro && showPayment && <div className="alert-error text-sm">{erro}</div>}
      {podeAplicarDesconto && (
        <PaymentDiscountFields
          inputId="desconto-fechar"
          subtotal={comanda.subtotal}
          discountValue={descontoValor}
          discountInput={descontoInput}
          onDiscountChange={setDescontoInput}
          total={totalComDesconto}
          disabled={fechar.isPending}
        />
      )}
      {podeCobrarPendencia && comanda.pendenciasCliente && (
        <label className="flex items-start gap-3 rounded-xl border border-orange/40 bg-orange-soft p-3 text-sm" data-testid="fechar-cobrar-pendencia">
          <input
            type="checkbox"
            className="mt-0.5 h-5 w-5 shrink-0"
            checked={cobrarPendencias}
            disabled={fechar.isPending}
            onChange={(e) => setCobrarPendencias(e.target.checked)}
          />
          <span>
            <strong>Cobrar também a conta pendente: {formatCurrency(comanda.pendenciasCliente.saldo)}</strong>
            <span className="block text-ink-muted">{avisoPendencia}. Marcando, essas contas ficam quitadas junto com esta comanda.</span>
          </span>
        </label>
      )}
      {pagoParcial > 0 && (
        <div className="flex justify-between rounded-xl border border-line bg-surface-lighter p-3 text-sm" data-testid="fechar-ja-pago">
          <span className="text-ink-muted">Já pago em itens (fica no caixa)</span>
          <strong className="tabular-nums">− {formatCurrency(pagoParcial)}</strong>
        </div>
      )}
      {!clienteElegivelParaPendente && (
        <p className="rounded-xl border border-line bg-surface-lighter p-3 text-sm text-ink-muted">
          Para deixar esta conta pendente, associe antes um cliente cadastrado com telefone válido.
        </p>
      )}
    </div>
  );

  return (
    <div className={`space-y-4 ${hasActionBar ? 'page-with-action-bar' : 'pb-2'} ${aberta && barraEmUmaLinha ? 'comanda-barra-baixa' : ''}`}>
      {caixaQuery.isError && <div role="alert" className="alert-error">Nao foi possivel consultar o caixa. A tela nao pode confirmar se ha um turno ativo.</div>}
      <header className="space-y-2">
        <button
          type="button"
          aria-label="Voltar às comandas"
          className="-ml-2 inline-flex min-h-11 items-center gap-1 rounded-xl px-2 font-semibold text-orange-dark"
          onClick={() => navigate('/operacao/comandas')}
        >
          <IconChevronLeft className="h-5 w-5" />
          Comandas
        </button>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="page-title break-words">{rotuloComanda(comanda)}</h1>
            <p className="mt-1 text-sm leading-snug text-ink-muted">
              {[
                comanda.cliente && comanda.cliente.nome.trim() !== rotuloComanda(comanda).trim() ? comanda.cliente.nome : null,
                comanda.cliente?.telefone ? formatPhone(comanda.cliente.telefone) : null,
                aberta ? `aberta há ${tempoDecorrido(comanda.createdAt)}` : null,
              ].filter(Boolean).join(' · ')}
            </p>
          </div>
            <button
              type="button"
              aria-label="Enviar número sequencial da comanda pelo WhatsApp"
              title={comanda.cliente?.telefone ? 'Enviar número da comanda pelo WhatsApp' : 'Cadastre um telefone para o cliente'}
              className={BOTAO_WHATSAPP}
              disabled={!comanda.cliente?.telefone || comanda.numero == null}
              onClick={enviarNumeroComandaWhatsApp}
            >
              <IconWhatsApp className="h-5 w-5" />
            </button>
        </div>
        {totalPendenteCozinha > 0 && <p className="text-sm font-semibold text-orange-dark">Pendente na cozinha: {formatCurrency(totalPendenteCozinha)}</p>}
        {totalPendenteBar > 0 && <p className="text-sm font-semibold text-orange-dark">Pendente no bar: {formatCurrency(totalPendenteBar)}</p>}
      </header>

        {aberta && atendimentoPendente && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-brand-200 bg-brand-50 p-3 text-ink">
            <div className="min-w-0">
              <strong>Servir pedido do portal</strong>
              <p className="mt-1 text-sm">{resumoItensBalcao(atendimentoPendente.itens)}</p>
            </div>
            <button
              type="button"
              className="touch-btn-secondary touch-btn-sm"
              disabled={confirmarAtendimentoBalcao.isPending}
              onClick={() => {
                const pedidoIds = atendimentoPendente.pedidoIds;
                if (!pedidoIds.length) {
                  marcarAtendido(id);
                  return;
                }
                confirmarAtendimentoBalcao.mutate(pedidoIds);
              }}
            >
              {confirmarAtendimentoBalcao.isPending ? 'Confirmando...' : 'Entregue'}
            </button>
          </div>
        )}
        {aberta && comanda.solicitacaoPagamentoEm && <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-orange/40 bg-orange-soft p-3 text-orange-dark"><strong>Cliente solicitou atendimento para pagamento</strong><button type="button" className="touch-btn-secondary touch-btn-sm" disabled={resolverSolicitacao.isPending} onClick={() => resolverSolicitacao.mutate()}>{resolverSolicitacao.isPending ? 'Resolvendo...' : 'Resolver solicitação'}</button></div>}
        {!aberta && (
          <div className="card space-y-1 text-sm">
            {comanda.desconto > 0 && <>
            <div className="flex justify-between text-ink-muted">
              <span>Subtotal</span>
              <span className="tabular-nums">{formatCurrency(comanda.subtotal)}</span>
            </div>
            <div className="flex justify-between text-ink-muted">
              <span>Desconto</span>
              <span className="tabular-nums text-danger">− {formatCurrency(comanda.desconto)}</span>
            </div>
            </>}
            <div className="flex items-baseline justify-between gap-3 font-semibold">
              <span>Total</span>
              <span className="text-2xl font-bold tabular-nums">{formatCurrency(totalParcialComanda)}</span>
            </div>
            {pagoParcial > 0 && faltaPagar > 0 && (
              <p className="text-ink-muted tabular-nums" data-testid="comanda-pago-falta">
                Pago {formatCurrency(pagoParcial)} · <strong className="text-ink">falta {formatCurrency(faltaPagar)}</strong>
              </p>
            )}
          </div>
        )}

      {avisoPendencia && (
        <div role="alert" className="card flex items-start gap-3 border-orange/50 bg-orange-soft" data-testid="aviso-pendencia-cliente">
          <span aria-hidden className="text-2xl leading-none">⚠️</span>
          <div className="min-w-0 text-sm">
            <p className="font-semibold text-orange-dark">{avisoPendencia}</p>
            <p className="text-ink-muted">
              {podeCobrarPendencia ? 'Dá para cobrar junto ao fechar a comanda.' : 'Avise quem pode receber conta pendente antes de fechar.'}
            </p>
          </div>
        </div>
      )}

      {erro && !showAddItem && !showPayment && !showPagarItens && <div className="alert-error">{erro}</div>}
      <div className="space-y-3">
        <nav className="segmented-control" aria-label="Visualização dos itens da comanda">
          <button
            type="button"
            className={`segmented-control-btn ${visaoItens === 'PEDIDOS' ? 'segmented-control-btn-active' : 'segmented-control-btn-inactive'}`}
            aria-pressed={visaoItens === 'PEDIDOS'}
            onClick={() => setVisaoItens('PEDIDOS')}
          >
            Pedidos ({comanda.pedidos.length})
          </button>
          <button
            type="button"
            className={`segmented-control-btn ${visaoItens === 'RESUMO' ? 'segmented-control-btn-active' : 'segmented-control-btn-inactive'}`}
            aria-pressed={visaoItens === 'RESUMO'}
            onClick={() => setVisaoItens('RESUMO')}
          >
            Resumo da conta
          </button>
          <button
            type="button"
            aria-label="Enviar resumo da conta pelo WhatsApp"
            title={comanda.cliente?.telefone ? 'Enviar resumo da conta pelo WhatsApp' : 'Cadastre um telefone para o cliente'}
            className={BOTAO_WHATSAPP}
            disabled={!comanda.cliente?.telefone || !resumoConfiguracaoCarregada}
            onClick={enviarResumoContaWhatsApp}
          >
            <IconWhatsApp className="h-6 w-6" />
          </button>
        </nav>

        {!resumoConfiguracaoCarregada && visaoItens === 'RESUMO' ? (
          <p role="status" className="rounded-xl border border-line bg-surface p-4 text-center text-sm text-ink-muted">
            {contextoErro
              ? 'Não foi possível carregar a regra de cobrança da cozinha. O resumo está oculto até a configuração ser validada.'
              : 'Carregando a regra de cobrança da cozinha…'}
          </p>
        ) : visaoItens === 'PEDIDOS' ? (
          <>
        {ordenarPedidosPorSenhaDecrescente(comanda.pedidos).filter(pedidoVisivelNaComanda).map((pedido) => {
          const naCozinha = pedidoVaiParaCozinha(pedido.itens) && pedido.status !== 'CANCELADO';
          const avisoNaEstacao = estacaoDoPedido(pedido) === 'BAR'
            ? contexto.whatsappPedidoProntoNoBar
            : contexto.whatsappPedidoProntoNaCozinha;
          const podeAvisarCliente =
            contexto.whatsappPedidoProntoEnabled &&
            !avisoNaEstacao &&
            pedido.status === 'PRONTO' &&
            pedido.itens.some((item) => item.exigePreparo && !item.cancelamentoPendenteEm && !item.canceladoEm) &&
            !pedido.clienteAvisadoEm;
          const abrirWhatsAppPedidoPronto = () => {
            const cliente = comanda.cliente;
            if (!cliente?.telefone) return;
            const url = linkWhatsAppPedidoPronto({
              telefone: cliente.telefone,
              clienteNome: cliente.nome,
              numeroPedido: pedido.numero,
              nomeEmpresa: cervejaria?.nome ?? 'nossa empresa',
            });
            if (!url) return;
            window.sessionStorage.setItem(avisoWhatsAppStorageKey, pedido.id);
            setPedidoWhatsAppAbertoId(pedido.id);
            navegarParaWhatsApp(url);
          };
          return (
          <section key={pedido.id} className="card divide-y divide-line !px-3.5 !py-1">
            <div className="flex min-h-9 items-center justify-between gap-2">
              <span className="text-xs font-semibold uppercase tracking-wide text-ink-faint">
                Senha {pedido.numero}
              </span>
              <div className="flex min-w-0 items-center gap-2">
                {(naCozinha || pedido.itens.some((item) => !item.exigePreparo && !item.canceladoEm)) && (
                  <Situacao rotulo={rotuloStatusPedidoResumo(pedido)} />
                )}
              </div>
            </div>
            {pedido.observacao && <p className="py-2 text-[0.8125rem] leading-snug text-ink-muted">Obs: {pedido.observacao}</p>}
            {pedido.itens.map((item) => {
              const itemEmCancelamento = Boolean(item.cancelamentoPendenteEm || item.canceladoEm);
              const quantidadeEditavel = aberta && !itemEmCancelamento && !item.combo && podeAlterarQuantidadeItemComanda(comanda, pedido, item);
              const entregue = pedido.status === 'ENTREGUE' || (Boolean(item.tapId) && !item.exigePreparo && pedido.status !== 'CANCELADO' && pedido.status !== 'CANCELAMENTO_PENDENTE');
              const removivel = aberta && !itemEmCancelamento && (entregue
                ? podeCancelarItemEntregue
                : podeCancelarItem && podeRemoverItemComanda(comanda, pedido, item));
              const itemConfirmado = itemConfirmadoNaComanda(pedido, item);
              const produto = produtoPorId.get(item.produtoId);
              const podeIncrementar = podeIncrementarItemComanda(produto, saldos, acompanhaSaldo, item.volumeMl);
              const situacaoDoItem = item.cancelamentoPendenteEm
                ? 'Cancelamento pendente'
                : pedido.itens.filter((linha) => !linha.canceladoEm).length > 1
                  ? rotuloStatusItemPedido(pedido, item)
                  : itemConfirmado ? null : 'Pendente';
              const alterandoEsteItem =
                (removerItem.isPending && removerItem.variables?.itemId === item.id) ||
                (alterarQuantidadeItem.isPending && alterarQuantidadeItem.variables?.itemId === item.id);

              return (
              <div key={item.id} data-comanda-item-id={item.id} className="py-2.5">
                <div className={`flex items-start justify-between gap-3 text-[0.9375rem] font-semibold leading-snug ${itemConfirmado ? '' : 'text-ink-muted'}`}>
                  <div className="min-w-0 flex-1">
                    <span className="break-words">{nomeComVolume(item)}</span>
                    {item.cancelamentoPendenteEm && <small className="ml-2 rounded-full border border-orange/40 bg-orange-soft px-2 py-0.5 text-[10px] font-bold text-orange-dark">Cancelamento solicitado</small>}
                    {item.canceladoEm && <small className="ml-2 rounded-full bg-surface-lighter px-2 py-0.5 text-[10px] font-bold text-ink-faint">Cancelado</small>}
                    {!item.canceladoEm && (item.quantidadePaga ?? 0) > 0 && (
                      <small className="ml-2 rounded-full border border-success/40 bg-success-soft px-2 py-0.5 text-[10px] font-bold text-success">
                        {(item.quantidadePaga ?? 0) >= item.quantidade ? 'Pago' : `${item.quantidadePaga} de ${item.quantidade} pago`}
                      </small>
                    )}
                  </div>
                  {!item.canceladoEm && <span className="shrink-0 tabular-nums">{formatCurrency(item.subtotal)}</span>}
                </div>
                {(item.combo || item.opcionais?.length || item.observacao || item.paraViagem) ? (
                  <div className="pt-0.5 text-[0.8125rem] leading-snug text-ink-muted">
                    {item.combo ? <div>Combo {item.combo.nome}{item.combo.grupoNome ? ` · ${item.combo.grupoNome}` : ''}</div> : null}
                    {item.opcionais?.length ? <div>Opcionais: {item.opcionais.map((o) => o.nome).join(', ')}</div> : null}
                    {item.observacao ? <div>Obs: {item.observacao}</div> : null}
                    {item.paraViagem ? <div>Para viagem</div> : null}
                  </div>
                ) : null}
                <div className="mt-1 flex min-h-9 items-center gap-2">
                  {quantidadeEditavel ? (
                    <div className="flex shrink-0 items-center rounded-xl bg-surface-lighter">
                      <button
                        type="button"
                        aria-label={`Remover um ${item.nome}`}
                        className="flex min-h-11 min-w-11 items-center justify-center rounded-lg text-base font-bold text-ink-muted active:bg-surface-lighter disabled:opacity-40"
                        disabled={itemEmEdicao || !podeCancelarItem}
                        onClick={() => {
                          if (item.quantidade <= 1) enviarRemocaoItem({ itemId: item.id });
                          else alterarQuantidadeItem.mutate({ itemId: item.id, quantidade: item.quantidade - 1 });
                        }}
                      >−</button>
                      <span className="min-w-6 text-center text-sm font-bold tabular-nums">{item.quantidade}</span>
                      <button
                        type="button"
                        aria-label={`Adicionar um ${item.nome}`}
                        className="flex min-h-11 min-w-11 items-center justify-center rounded-lg text-base font-bold text-ink active:bg-surface-lighter disabled:opacity-40"
                        disabled={itemEmEdicao || !podeIncrementar}
                        onClick={() => alterarQuantidadeItem.mutate({ itemId: item.id, quantidade: item.quantidade + 1 })}
                      >+</button>
                    </div>
                  ) : (
                    <span className="shrink-0 text-sm text-ink-muted">{item.quantidade} ×</span>
                  )}
                  {!item.canceladoEm && situacaoDoItem && <Situacao rotulo={situacaoDoItem} />}
                  {removivel && (
                    <button
                      type="button"
                      aria-label={`Remover ${item.nome}`}
                      onClick={() => {
                        if (entregue) {
                          removerItem.reset();
                          setErro('');
                          setItemParaCancelar({
                            id: item.id,
                            nome: nomeComVolume(item),
                            quantidade: item.quantidade,
                            precoUnit: item.precoUnit,
                            entregue: true,
                            controlaEstoque: Boolean(controlaEstoque && produto?.controlaEstoque),
                            idempotencyKey: crypto.randomUUID(),
                          });
                        } else if (item.quantidade > 1) {
                          removerItem.reset();
                          setErro('');
                          setItemParaCancelar({ id: item.id, nome: nomeComVolume(item), quantidade: item.quantidade, precoUnit: item.precoUnit, entregue: false, controlaEstoque: false, idempotencyKey: '' });
                        } else enviarRemocaoItem({ itemId: item.id });
                      }}
                      disabled={itemEmEdicao}
                      className="icon-btn-danger ml-auto"
                    ><IconTrash /></button>
                  )}
                </div>
                {item.cancelamentosEntregue?.map((cancelamento) => (
                  <div key={cancelamento.id} className="mt-1 rounded-md border border-orange/40 bg-orange-soft px-2 py-1 text-xs text-ink-muted">
                    Cancelamento de {cancelamento.quantidade} un. · {formatCurrency(cancelamento.valorRetirado)} retirados · {cancelamento.motivo}
                  </div>
                ))}

                {alterandoEsteItem && (
                  <span className="sr-only">Atualizando item</span>
                )}
              </div>
            );
            })}
            {podeAvisarCliente && comanda.cliente?.telefone && (
              <div className="flex justify-end border-t border-line pt-2">
                {pedidoWhatsAppAbertoId === pedido.id ? (
                  <button
                    type="button"
                    className="touch-btn-primary touch-btn-sm"
                    disabled={marcarClienteAvisado.isPending}
                    onClick={() => marcarClienteAvisado.mutate(pedido.id)}
                  >
                    {marcarClienteAvisado.isPending && marcarClienteAvisado.variables === pedido.id
                      ? 'Salvando...'
                      : 'Marcar como avisado'}
                  </button>
                ) : (
                  <button
                    type="button"
                    className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-success-soft px-3 text-sm font-semibold text-success transition-colors hover:bg-success/20"
                    onClick={abrirWhatsAppPedidoPronto}
                  >
                    <IconWhatsApp className="h-5 w-5" /> Pedido pronto
                  </button>
                )}
              </div>
            )}
          </section>
        );
        })}
          </>
        ) : (
          <section className="card space-y-3">
            {resumoItens.length === 0 ? (
              <p className="py-4 text-center text-sm text-ink-faint">Ainda não há itens válidos para resumir.</p>
            ) : (
              <>
                <div className="hidden grid-cols-[minmax(0,1fr)_5rem_8rem_8rem] gap-3 border-b border-line pb-2 text-xs font-semibold uppercase tracking-wide text-ink-faint sm:grid">
                  <span>Produto</span><span className="text-right">Qtd.</span><span className="text-right">Valor</span><span className="text-right">Total</span>
                </div>
                <ul className="divide-y divide-line">
                  {resumoItens.map((linha) => (
                    <li key={linha.chave} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1 py-3 sm:grid-cols-[minmax(0,1fr)_5rem_8rem_8rem] sm:items-center">
                      <span className="min-w-0 font-medium">{linha.nome}</span>
                      <span className="text-right text-sm tabular-nums">{linha.quantidade}x</span>
                      <span className="col-start-1 text-xs text-ink-faint sm:col-auto sm:text-right">Valor {formatCurrency(linha.precoMedio)}</span>
                      <strong className="row-span-2 self-center text-right tabular-nums sm:row-span-1">{formatCurrency(linha.total)}</strong>
                    </li>
                  ))}
                </ul>
                <div className="space-y-2 border-t border-line pt-3">
                  <div className="flex justify-between text-sm text-ink-muted">
                    <span>Subtotal dos itens</span>
                    <span className="tabular-nums">{formatCurrency(comanda.subtotal)}</span>
                  </div>
                  {comanda.desconto > 0 && (
                    <div className="flex justify-between text-sm text-ink-muted">
                      <span>Desconto</span><span className="tabular-nums">− {formatCurrency(comanda.desconto)}</span>
                    </div>
                  )}
                  <div className="flex justify-between border-t border-line pt-2 text-base font-bold">
                    <span>Total da conta</span>
                    <span className="tabular-nums">{formatCurrency(comanda.total)}</span>
                  </div>
                  {comanda.valorEmAberto > 0 && (
                    <div className="flex justify-between text-sm font-semibold text-orange-dark">
                      <span>Valor em aberto</span>
                      <span className="tabular-nums">{formatCurrency(comanda.valorEmAberto)}</span>
                    </div>
                  )}
                </div>
              </>
            )}
            <p className="text-xs text-ink-faint">Itens cancelados ou com cancelamento pendente não entram neste resumo.</p>
          </section>
        )}

        {aberta && temItens && cozinhaPendente && !configuracaoFechamentoCarregada && (
          <p role="status" className="text-sm font-medium text-orange-dark bg-orange-soft rounded-[0.875rem] px-4 py-3">
            {contextoErro ? 'Não foi possível confirmar a configuração de fechamento. Atualize a tela para tentar novamente.' : 'Carregando a regra de fechamento da cozinha…'}
          </p>
        )}
        {aberta && temItens && cozinhaPendente && configuracaoFechamentoCarregada && !permitirFecharComCozinhaPendente && (
          <p className="text-sm font-medium text-orange-dark bg-orange-soft rounded-[0.875rem] px-4 py-3">
            Aguarde a entrega dos itens {origemBloqueio} antes de fechar a comanda.
          </p>
        )}
        {aberta && temItens && cozinhaPendente && permitirFecharComCozinhaPendente && (
          <p className="text-sm font-medium text-orange-dark bg-orange-soft rounded-[0.875rem] px-4 py-3">
            Há pedido ainda não entregue {ondePendente}. O fechamento e o pagamento estão liberados pela configuração.
          </p>
        )}

        {aberta && !temItens && (
          <p className="px-4 py-10 text-center text-ink-muted">
            Nenhum item ainda. Adicione itens para registrar consumo.
          </p>
        )}
      </div>

      {!aberta && (
        <div className="rounded-xl bg-surface-lighter border border-line px-4 py-3 text-sm text-ink-muted leading-relaxed">
          {cancelada ? (
            <>Comanda cancelada — encerrada sem consumação.</>
          ) : comanda.pagamentos.length > 0 ? (
            <>
              Pagamento confirmado — comanda registrada, sem edição.
              Para novos pedidos, use <span className="font-semibold text-ink-soft">Nova comanda</span> abaixo.
            </>
          ) : comanda.contaPendente ? (
            <>Conta pendente registrada para {comanda.cliente?.nome}.</>
          ) : comanda.desconto >= comanda.subtotal && comanda.subtotal > 0 ? (
            <>Cortesia confirmada — comanda encerrada sem pagamento.</>
          ) : (
            <>Comanda fechada — somente leitura.</>
          )}
        </div>
      )}

      {!aberta && comanda.pagamentos.length > 0 && (
        <div className="card space-y-2">
          <h3 className="text-sm font-medium text-ink-muted">Pagamentos confirmados</h3>
          {comanda.pagamentos.map((pagamento) => (
            <div key={pagamento.id} className="flex justify-between">
              <span>{PAYMENT_LABELS[pagamento.forma]}</span>
              <span className="font-bold tabular-nums">{formatCurrency(pagamento.valor)}</span>
            </div>
          ))}
        </div>
      )}

      {comanda.contaPendente && (
        <div className="card space-y-2 border-orange/30">
          <h3 className="text-sm font-semibold text-orange-dark">Conta pendente</h3>
          <div className="flex justify-between text-sm"><span>Recebido</span><strong>{formatCurrency(comanda.contaPendente.recebido)}</strong></div>
          <div className="flex justify-between text-sm"><span>Saldo</span><strong>{formatCurrency(comanda.contaPendente.saldo)}</strong></div>
        </div>
      )}

      {aberta && temItens && podeReceber && itensPagaveis.length > 0 && faltaPagar > 0 && (
        <div className="card flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 text-sm">
            <p className="font-semibold">Alguém vai embora antes?</p>
            <p className="text-ink-muted">Pague só os itens da pessoa; a comanda continua aberta.</p>
          </div>
          <button
            type="button"
            className="touch-btn-secondary"
            onClick={() => { setErro(''); recomecarEnvios(envio.pagarItens, comandaAtualizadaEm); setShowPagarItens(true); }}
            data-audit="operacao-comanda-pagar-itens"
          >
            Pagar itens
          </button>
        </div>
      )}

      {aberta && (
        <MobileActionBar className={`comanda-barra ${barraEmUmaLinha ? 'comanda-barra-unica' : ''}`}>
          <div className="comanda-total">
            <div className="min-w-0 text-sm text-ink-muted">
              <p>Total · {totalItens === 1 ? '1 item' : `${totalItens} itens`}</p>
              {pagoParcial > 0 && (
                <p className="tabular-nums" data-testid="comanda-pago-falta">
                  Pago {formatCurrency(pagoParcial)} · <strong className="text-ink">falta {formatCurrency(faltaPagar)}</strong>
                </p>
              )}
              {!temItens && podeCancelarComanda && <p className="text-xs">Sem consumação — use Encerrar comanda para cancelar.</p>}
            </div>
            <p className="shrink-0 text-2xl font-bold leading-7 tabular-nums text-ink">{formatCurrency(totalParcialComanda)}</p>
          </div>
          <div className="comanda-acoes">
            {aberta && podeOperarComanda && (
              <button
                type="button"
                className={`touch-btn-primary comanda-acao-itens min-w-0 flex-1 ${temItens ? '' : 'order-last'}`}
                onClick={() => {
                  setErro('');
                  setItensAdicionadosMessage('');
                  recomecarEnvios(envio.lancar, comandaAtualizadaEm);
                  setShowAddItem(true);
                }}
              >
                + Itens
              </button>
            )}
            {podeFechar && (
              <button type="button" className={`${podeOperarComanda ? 'touch-btn-soft' : 'touch-btn-primary'} comanda-acao-fechar min-w-0 flex-1`} onClick={openPayment} disabled={!podeFecharComanda || !podeReceber || (cozinhaPendente && !configuracaoFechamentoCarregada)} data-audit="operacao-comanda-fechar">
                Fechar Comanda
              </button>
            )}
            {temItens && cozinhaPendente && !permitirFecharComCozinhaPendente && (
              <button type="button" className="touch-btn-primary min-w-0 flex-1 !px-2" disabled>
                Aguardando entrega {origemBloqueio}
              </button>
            )}
            {!temItens && podeCancelarComanda && (
              <button
                type="button"
                className="touch-btn-danger shrink-0"
                onClick={() => cancelar.mutate()}
                disabled={cancelar.isPending}
                data-audit="operacao-comanda-cancelar"
              >
                {cancelar.isPending ? 'Encerrando...' : 'Encerrar comanda'}
              </button>
            )}
          </div>
        </MobileActionBar>
      )}

      {!aberta && comanda.tipo !== 'AVULSA' && (
        <MobileActionBar>
          <button
            type="button"
            className="touch-btn-primary w-full"
            onClick={() => abrirNova.mutate()}
            disabled={abrirNova.isPending || !caixaAberto || caixaQuery.isError}
          >
            {abrirNova.isPending
              ? 'Abrindo...'
              : caixaQuery.isError
                ? 'Nao foi possivel consultar o caixa'
                : !caixaAberto
                ? 'Caixa fechado — abra para nova comanda'
                : `Nova comanda · ${rotuloComanda(comanda)}`}
          </button>
        </MobileActionBar>
      )}

      <AdicionarItensOperacaoModal
        open={showAddItem}
        onClose={fecharAdicionarItens}
        pontoVendaId={comanda?.pontoVendaId ?? ''}
        sessaoCaixaId={caixaData?.sessao?.id}
        tapsEnabled={contexto.tapsEnabled}
        produtos={produtos ?? []}
        linhas={carrinho}
        onSelecionar={adicionar}
        onAlterar={alterarQuantidade}
        onConfirm={() => lancarItensComChave(carrinho, true)}
        onLaunchTapItem={(produto, configuracao) => lancarItensComChave([{
          produto,
          quantidade: configuracao.quantidade ?? 1,
          tapId: configuracao.tapId,
          volumeMl: configuracao.volumeMl,
          precoUnit: configuracao.precoUnit,
        }])}
        totalComandaAtual={comanda?.subtotal ?? 0}
        isPending={lancarItens.isPending}
        error={showAddItem ? erro : undefined}
        successMessage={showAddItem ? itensAdicionadosMessage : undefined}
        saldos={saldos}
        controlaEstoque={acompanhaSaldo}
        confirmLabel="Lançar na comanda"
      />

      <PagarItensModal
        open={showPagarItens && podeReceber}
        onClose={() => { if (!pagarItens.isPending) { setShowPagarItens(false); setErro(''); } }}
        itens={itensPagaveis}
        falta={faltaPagar}
        erro={showPagarItens ? erro : undefined}
        isPending={pagarItens.isPending}
        onConfirm={(input) => pagarItens.mutate(input)}
      />

      <PaymentFormModal
        open={showPayment && podeFecharComanda && podeReceber}
        onClose={() => {
          setShowPayment(false);
          setErro('');
        }}
        title="Fechar Comanda"
        totalLabel="Total a pagar"
        total={totalAPagar}
        paymentForm={paymentForm}
        setPaymentForm={setPaymentForm}
        onConfirm={() => handleClose()}
        isPending={fechar.isPending}
        headerExtra={paymentHeaderExtra}
        deferLabel="Deixar pendente"
        secondaryAction={comanda ? (
          <button
            type="button"
            className="touch-btn-secondary w-full min-h-14"
            disabled={fechar.isPending}
            onClick={() => navigate(`/operacao/comandas?pontoVendaId=${encodeURIComponent(comanda.pontoVendaId)}&selecionar=${encodeURIComponent(comanda.id)}`)}
          >
            Selecionar comandas
          </button>
        ) : undefined}
        deferDisabled={!clienteElegivelParaPendente || totalAPagar <= 0 || cobrarPendencias}
        deferConfirmation={(
          <div className="space-y-2 text-center">
            <p className="font-semibold">A comanda será encerrada sem receber agora.</p>
            <p className="leading-relaxed text-ink-soft">O valor de <strong className="text-ink">{formatCurrency(totalAPagar)}</strong> ficará vinculado a <strong className="text-ink">{comanda.cliente?.nome}</strong> pelo telefone {formatPhone(comanda.cliente?.telefone ?? '')} e não entrará nos recebimentos deste caixa.</p>
          </div>
        )}
        onConfirmDefer={() => handleClose(true)}
      />

      <Modal
        open={showReceipt}
        onClose={() => {
          setShowReceipt(false);
          navigate('/operacao/comandas');
        }}
        title="Comanda Fechada"
        aviso="ok"
      >
        {closedComanda && (
          <div className="space-y-4 text-center">
            <div>
              <p className="text-4xl font-extrabold tracking-tight text-ink tabular-nums">{formatCurrency(closedComanda.total)}</p>
              <p className="mt-1 font-semibold text-ink-soft">{rotuloComanda(closedComanda)}</p>
            </div>
            <div className="space-y-1 text-sm">
              {closedComanda.contaPendente ? (
                <div className="space-y-1">
                  <p className="font-semibold text-orange-dark">Conta pendente registrada</p>
                  <p className="text-sm text-ink-muted">Cliente: {closedComanda.cliente?.nome} · saldo {formatCurrency(closedComanda.contaPendente.saldo)}</p>
                </div>
              ) : closedComanda.pagamentos.length === 0 ? (
                <p className="font-semibold text-success">Cortesia — sem pagamento</p>
              ) : (
                closedComanda.pagamentos.map((pagamento) => (
                  <p key={pagamento.id} className="text-ink-muted">
                    {PAYMENT_LABELS[pagamento.forma]}: {formatCurrency(pagamento.valor)}
                  </p>
                ))
              )}
              {pendenciaRecebida > 0 && (
                <p className="font-semibold text-success" data-testid="recibo-pendencia">
                  + Conta pendente anterior quitada: {formatCurrency(pendenciaRecebida)}
                </p>
              )}
            </div>
            <button
              type="button"
              className="touch-btn-primary w-full"
              onClick={() => {
                setShowReceipt(false);
                navigate('/operacao/comandas');
              }}
            >
              OK
            </button>
          </div>
        )}
      </Modal>
      {itemParaCancelar?.entregue ? <CancelarItemEntregueModal
        item={itemParaCancelar}
        disabled={removerItem.isPending}
        erro={removerItem.error instanceof ApiError ? removerItem.error.message : null}
        onClose={() => setItemParaCancelar(null)}
        onConfirmar={({ quantidade, motivo, tratamentoEstoque }) => {
          if (!itemParaCancelar) return;
          enviarRemocaoItem({ itemId: itemParaCancelar.id, quantidade, delivered: {
            motivo, tratamentoEstoque, quantidadeEsperada: itemParaCancelar.quantidade,
            idempotencyKey: itemParaCancelar.idempotencyKey,
          } });
        }}
      /> : <CancelarQuantidadeModal
        open={itemParaCancelar !== null}
        nomeItem={itemParaCancelar?.nome ?? ''}
        quantidadeDisponivel={itemParaCancelar?.quantidade ?? 0}
        disabled={removerItem.isPending}
        erro={removerItem.error instanceof ApiError ? removerItem.error.message : null}
        onClose={() => setItemParaCancelar(null)}
        onConfirmar={(quantidade) => {
          if (!itemParaCancelar) return;
          enviarRemocaoItem({ itemId: itemParaCancelar.id, quantidade });
        }}
      />}
    </div>
  );
}

function CancelarItemEntregueModal({ item, disabled, erro, onClose, onConfirmar }: {
  item: { id: string; nome: string; quantidade: number; precoUnit: number; controlaEstoque: boolean };
  disabled: boolean;
  erro: string | null;
  onClose: () => void;
  onConfirmar: (input: { quantidade: number; motivo: string; tratamentoEstoque: 'ERRO_LANCAMENTO' | 'PREPARADO_ENTREGUE_OU_PERDIDO' }) => void;
}) {
  const [quantidade, setQuantidade] = useState(String(item.quantidade));
  const [motivo, setMotivo] = useState('');
  const [tratamentoEstoque, setTratamentoEstoque] = useState<'ERRO_LANCAMENTO' | 'PREPARADO_ENTREGUE_OU_PERDIDO'>('PREPARADO_ENTREGUE_OU_PERDIDO');
  const quantidadeValida = /^\d+$/.test(quantidade) && Number(quantidade) >= 1 && Number(quantidade) <= item.quantidade;
  const valorRetirado = quantidadeValida ? Number(quantidade) * item.precoUnit : 0;

  return <Modal open onClose={disabled ? () => {} : onClose} title="Cancelar item já entregue" compact>
    <div className="space-y-4">
      <div className="rounded-xl border border-line bg-surface-lighter p-3">
        <p className="text-sm font-semibold">{item.nome}</p>
        <label className="mt-3 block text-sm font-medium" htmlFor="cancel-delivered-quantity">Quantidade a cancelar</label>
        <input id="cancel-delivered-quantity" type="number" min={1} max={item.quantidade} step={1} value={quantidade}
          onChange={(event) => setQuantidade(event.target.value)} className="field mt-1 min-h-12 w-full" />
        <p className="mt-2 text-sm">Valor que sai da cobrança: <strong>{formatCurrency(valorRetirado)}</strong></p>
      </div>
      <fieldset className="space-y-2">
        <legend className="mb-1 text-sm font-semibold">Tratamento do estoque</legend>
        <label className="flex min-h-12 cursor-pointer items-start gap-3 rounded-xl border border-line p-3">
          <input type="radio" name="tratamento-estoque-entregue" checked={tratamentoEstoque === 'ERRO_LANCAMENTO'} disabled={disabled}
            onChange={() => setTratamentoEstoque('ERRO_LANCAMENTO')} className="mt-1 h-5 w-5 shrink-0" />
          <span className="text-sm"><strong>Erro de lançamento.</strong> A quantidade não foi consumida. O sistema reverte somente uma baixa de estoque existente e compatível com este pedido.</span>
        </label>
        <label className="flex min-h-12 cursor-pointer items-start gap-3 rounded-xl border border-line p-3">
          <input type="radio" name="tratamento-estoque-entregue" checked={tratamentoEstoque === 'PREPARADO_ENTREGUE_OU_PERDIDO'} disabled={disabled}
            onChange={() => setTratamentoEstoque('PREPARADO_ENTREGUE_OU_PERDIDO')} className="mt-1 h-5 w-5 shrink-0" />
          <span className="text-sm"><strong>Preparado, entregue ou perdido.</strong> O item sai da cobrança e o estoque não retorna.</span>
        </label>
        {!item.controlaEstoque && <p className="text-xs text-ink-muted">Este produto não tem controle de estoque ativo; nenhum movimento será criado.</p>}
      </fieldset>
      <label className="block text-sm font-semibold" htmlFor="cancel-delivered-reason">Motivo obrigatório</label>
      <textarea id="cancel-delivered-reason" value={motivo} maxLength={500} rows={3} disabled={disabled}
        onChange={(event) => setMotivo(event.target.value)} placeholder="Descreva por que o item deve sair da cobrança"
        className="field min-h-24 w-full resize-y" />
      {erro && <p role="alert" className="text-sm text-danger">{erro}</p>}
    </div>
    <div className="mt-4 flex gap-2">
      <button type="button" className="touch-btn-orange min-h-12 flex-1" disabled={disabled} onClick={onClose}>Voltar</button>
      <button type="button" className="touch-btn-primary min-h-12 flex-1" disabled={disabled || !quantidadeValida || motivo.trim().length < 3}
        onClick={() => onConfirmar({ quantidade: Number(quantidade), motivo: motivo.trim(), tratamentoEstoque })}>
        {disabled ? 'Cancelando...' : 'Confirmar cancelamento'}
      </button>
    </div>
  </Modal>;
}
