import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError, formatCurrency } from '../../lib/api';
import { Loading } from '../../components/Loading';
import { EmptyState } from '../../components/EmptyState';
import { ComandasBuscaInput } from '../../components/ComandasBuscaInput';
import { MobileActionBar } from '../../components/MobileActionBar';
import {
  PaymentFormModal,
  createDefaultPaymentForm,
  toPaymentForma,
  type PaymentFormRow,
} from '../../components/PaymentFormModal';
import { parseCurrencyInput } from '../../lib/currency';
import { textoCorrespondeBuscaComanda } from '../../lib/comandas-busca';
import { PainelCaixaOperacao } from '../../components/operacao/PainelCaixaOperacao';
import { IconChevronRight, IconClipboard, IconPlus, IconSearch, IconWhatsApp } from '../../components/NavIcons';
import { useOperacaoContexto } from '../../hooks/useOperacaoContexto';
import { usePollInterval } from '../../hooks/usePollInterval';
import { useAuth } from '../../contexts/AuthContext';
import { linkWhatsAppPedidoPronto, navegarParaWhatsApp } from '../../lib/whatsapp';
import { connectSocket, getSocket } from '../../lib/socket';
import { useAtendimentoBalcao } from '../../hooks/useAtendimentoBalcao';
import { atendimentoBalcaoDaComanda, limparAtendimentosJaServidos } from '../../lib/atendimento-balcao';
import { useComandasAtendimentoAlarme } from '../../hooks/useComandasAtendimentoAlarme';
import {
  detalheComanda,
  estacaoDoPedido,
  faltaPagarComanda,
  mesasOperacionais,
  ordenarComandasAbertasOperacao,
  ordenarComandasParaOperacao,
  RESUMO_TURNO_VAZIO,
  rotuloComanda,
  type CaixaResposta,
  type ComandaOperacao,
  type FecharGrupoOperacaoResponse,
} from '../../lib/operacao';

function StatCard({ label, value }: { label: string; value: string }) {
  // Valor em reais é menor em vez de quebrar a linha: são três indicadores por linha no celular.
  const tamanho = value.length > 12 ? 'text-xs' : value.length > 11 ? 'text-sm' : value.startsWith('R$') ? 'text-base' : 'text-xl';
  return (
    <div className="card min-w-0 !rounded-2xl !px-3 !py-2.5">
      <p className={`flex h-7 items-center whitespace-nowrap font-bold tabular-nums text-ink sm:text-xl ${tamanho}`}>{value}</p>
      <p className="text-xs leading-tight text-ink-muted">{label}</p>
    </div>
  );
}

export function OperacaoComandasPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { cervejaria, canPermission } = useAuth();
  const podeAbrirComanda = canPermission('command.operate');
  const exibirKpis = cervejaria?.exibirKpisComanda ?? true;
  const colunaUnica = cervejaria?.comandasColunaUnica ?? true;
  const { contexto } = useOperacaoContexto();
  const { temPendente, pendentes } = useAtendimentoBalcao();
  const pontosVenda = contexto.ativo ? contexto.pontosVenda : [];
  const [searchParams, setSearchParams] = useSearchParams();
  const pontoVendaSelecionadoId = searchParams.get('pontoVendaId') ?? '';
  const [comandaTab, setComandaTab] = useState<'ABERTA' | 'FECHADA'>('ABERTA');
  const [buscaComanda, setBuscaComanda] = useState('');
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [showGroupPayment, setShowGroupPayment] = useState(false);
  const [paymentForm, setPaymentForm] = useState<PaymentFormRow[]>([{ forma: 'PIX', valor: '' }]);
  const [groupError, setGroupError] = useState('');
  const fecharGrupoEmAndamento = useRef(false);
  const avisoWhatsAppStorageKey = 'quiver:aviso-whatsapp:comandas';
  const [avisoWhatsAppAbertoId, setAvisoWhatsAppAbertoId] = useState<string | null>(() =>
    window.sessionStorage.getItem(avisoWhatsAppStorageKey),
  );
  const [avisoError, setAvisoError] = useState('');
  const isAbertas = comandaTab === 'ABERTA';

  const pontoAtivo = pontosVenda.some((ponto) => ponto.id === pontoVendaSelecionadoId)
    ? pontoVendaSelecionadoId
    : pontosVenda[0]?.id || '';
  const pollMs = usePollInterval(30_000);

  const caixaQuery = useQuery({
    queryKey: ['operacao-caixa', pontoAtivo],
    queryFn: () => api.get<CaixaResposta>(`/api/operacao/caixa?pontoVendaId=${pontoAtivo}`),
    enabled: Boolean(pontoAtivo),
    refetchInterval: pollMs,
  });
  const caixaData = caixaQuery.data;
  // Uma nova tentativa volta a consulta para "carregando"; sem nenhuma resposta ainda, o aviso continua na tela.
  const caixaSemResposta = caixaQuery.isError || (!caixaData && caixaQuery.errorUpdateCount > 0);
  const caixaAberto = caixaData?.sessao?.status === 'ABERTO';
  const sessaoCaixaId = caixaQuery.isSuccess && caixaAberto ? caixaData!.sessao!.id : null;
  const queryComandasTurno = (status: 'ABERTA' | 'FECHADA') => {
    const params = new URLSearchParams({
      status,
      pontoVendaId: pontoAtivo,
      sessaoCaixaId: sessaoCaixaId ?? '',
    });
    return `/api/operacao/comandas?${params.toString()}`;
  };

  const abertasQuery = useQuery({
    queryKey: ['operacao-comandas', 'ABERTA', pontoAtivo, sessaoCaixaId],
    queryFn: () => api.get<ComandaOperacao[]>(queryComandasTurno('ABERTA')),
    refetchInterval: pollMs,
    enabled: Boolean(pontoAtivo && sessaoCaixaId),
  });

  const fechadasQuery = useQuery({
    queryKey: ['operacao-comandas', 'FECHADA', pontoAtivo, sessaoCaixaId],
    queryFn: () => api.get<ComandaOperacao[]>(queryComandasTurno('FECHADA')),
    refetchInterval: pollMs,
    enabled: Boolean(pontoAtivo && sessaoCaixaId),
  });

  useEffect(() => {
    if (!cervejaria?.id) return;
    connectSocket(cervejaria.id);
    const socket = getSocket();
    const atualizarComandas = () => {
      void queryClient.invalidateQueries({ queryKey: ['operacao-comandas'] });
    };
    socket.on('operacao:comanda-atualizada', atualizarComandas);
    socket.on('operacao:pedido-atualizado', atualizarComandas);
    return () => {
      socket.off('operacao:comanda-atualizada', atualizarComandas);
      socket.off('operacao:pedido-atualizado', atualizarComandas);
    };
  }, [cervejaria?.id, queryClient]);

  const abertasTurno = sessaoCaixaId && !abertasQuery.isError ? (abertasQuery.data ?? []) : [];
  const fechadasTurno = sessaoCaixaId && !fechadasQuery.isError ? (fechadasQuery.data ?? []) : [];
  const erroConsultaComandas = abertasQuery.isError || fechadasQuery.isError;

  // Pedido do portal a servir vem dos dados da comanda: aparece mesmo que esta tela
  // não estivesse aberta quando ele chegou. O aviso em tempo real só adianta o destaque.
  const servirNoBalcao = useMemo(
    () => new Set(abertasTurno.filter((comanda) => atendimentoBalcaoDaComanda(comanda)).map((comanda) => comanda.id)),
    [abertasTurno],
  );
  const precisaServir = useCallback(
    (comandaId: string) => servirNoBalcao.has(comandaId) || temPendente(comandaId),
    [servirNoBalcao, temPendente, pendentes],
  );
  useEffect(() => {
    if (!abertasQuery.isSuccess || !fechadasQuery.isSuccess) return;
    const abertas = new Set(abertasTurno.map((comanda) => comanda.id));
    const fechadas = new Set(fechadasTurno.map((comanda) => comanda.id));
    const dadosDe = Math.min(abertasQuery.dataUpdatedAt, fechadasQuery.dataUpdatedAt);
    limparAtendimentosJaServidos((comandaId) => {
      if (abertas.has(comandaId)) return servirNoBalcao.has(comandaId);
      return fechadas.has(comandaId) ? false : undefined;
    }, dadosDe);
  }, [abertasQuery.isSuccess, abertasQuery.dataUpdatedAt, fechadasQuery.isSuccess, fechadasQuery.dataUpdatedAt, abertasTurno, fechadasTurno, servirNoBalcao]);

  const precisaAlarmeAtendimento = useMemo(
    () =>
      pendentes.length > 0 ||
      abertasTurno.some((comanda) => Boolean(comanda.solicitacaoPagamentoEm)),
    [abertasTurno, pendentes],
  );
  useComandasAtendimentoAlarme({
    ativo: cervejaria?.comandasAlarmeAtivo ?? true,
    intervaloSegundos: cervejaria?.comandasAlarmeIntervaloSegundos ?? 10,
    precisaAlarme: precisaAlarmeAtendimento,
  });

  const quantidadeMesas = contexto.ativo ? (contexto.quantidadeMesas ?? 0) : 0;
  const mesas = useMemo(
    () => (quantidadeMesas <= 0 ? null : mesasOperacionais(quantidadeMesas, abertasTurno)),
    [quantidadeMesas, abertasTurno],
  );

  const comandas = useMemo(() => {
    if (comandaTab === 'ABERTA') {
      // Grade física 1..N mantém posição de salão; priorização só na lista livre.
      if (quantidadeMesas > 0) return ordenarComandasParaOperacao(abertasTurno);
      return ordenarComandasAbertasOperacao(abertasTurno, precisaServir);
    }
    return ordenarComandasParaOperacao(fechadasTurno.filter((c) => c.tipo !== 'AVULSA'));
  }, [abertasTurno, comandaTab, fechadasTurno, quantidadeMesas, precisaServir]);

  const itensLista = useMemo(
    () =>
      (isAbertas && mesas
        ? mesas.map((mesa) => ({ mesa, comanda: mesa.comanda }))
        : comandas.map((comanda) => ({ mesa: null, comanda }))),
    [comandas, isAbertas, mesas],
  );

  const comandasFiltradas = useMemo(
    () =>
      itensLista.filter(({ mesa, comanda }) =>
        textoCorrespondeBuscaComanda(
          buscaComanda,
          comanda ? rotuloComanda(comanda) : `Mesa ${mesa!.numero}`,
          comanda?.numero,
          comanda?.identificador ?? String(mesa?.numero ?? ''),
        ),
      ),
    [itensLista, buscaComanda],
  );

  const resumo = useMemo(() => {
    if (!caixaAberto) return { ...RESUMO_TURNO_VAZIO };

    const contas = fechadasTurno.filter((c) => c.tipo !== 'AVULSA');
    const avulsas = fechadasTurno.filter((c) => c.tipo === 'AVULSA');
    return {
      comandasAbertas: abertasTurno.length,
      comandasFechadas: contas.length,
      vendasAvulsas: avulsas.length,
      receitaAvulsa: avulsas.reduce((soma, c) => soma + c.total, 0),
      // TAP-232: o que já foi pago escolhendo itens já está no caixa; aberto é só o que falta.
      valorAberto: abertasTurno.reduce((soma, c) => soma + faltaPagarComanda(c), 0),
      valorFechado: contas.reduce((soma, c) => soma + c.total, 0),
    };
  }, [caixaAberto, abertasTurno, fechadasTurno]);

  const selectedComandas = useMemo(
    () => abertasTurno.filter((c) => selectedIds.includes(c.id)),
    [abertasTurno, selectedIds],
  );

  const marcarClienteAvisado = useMutation({
    mutationFn: ({ comandaId, pedidoId }: { comandaId: string; pedidoId: string }) =>
      api.patch<{ clienteAvisadoEm: string }>(
        `/api/operacao/comandas/${comandaId}/pedidos/${pedidoId}/cliente-avisado`,
        {},
      ),
    onSuccess: () => {
      window.sessionStorage.removeItem(avisoWhatsAppStorageKey);
      setAvisoWhatsAppAbertoId(null);
      setAvisoError('');
      void queryClient.invalidateQueries({ queryKey: ['operacao-comandas'] });
    },
    onError: (cause) => {
      setAvisoError(cause instanceof ApiError ? cause.message : 'Não foi possível atualizar o aviso.');
    },
  });

  const totalGrupo = useMemo(
    // TAP-232: o servidor cobra no grupo só o que falta de cada comanda.
    () => selectedComandas.reduce((sum, c) => sum + faltaPagarComanda(c), 0),
    [selectedComandas],
  );

  const exitSelectMode = () => {
    setSelectMode(false);
    setSelectedIds([]);
    setShowGroupPayment(false);
    setGroupError('');
  };

  const toggleSelection = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const fecharGrupoMutation = useMutation({
    mutationFn: (pagamentos: { forma: 'DINHEIRO' | 'PIX' | 'CARTAO_DEBITO' | 'CARTAO_CREDITO'; valor: number }[]) =>
      api.post<FecharGrupoOperacaoResponse>('/api/operacao/comandas/fechar-grupo', {
        comandaIds: selectedIds,
        pagamentos,
      }),
    onSuccess: () => {
      setShowGroupPayment(false);
      exitSelectMode();
      queryClient.invalidateQueries({ queryKey: ['operacao-comandas'] });
    },
    onError: (err) => {
      setGroupError(err instanceof ApiError ? err.message : 'Erro ao fechar comandas');
    },
  });

  const abrirMesaLivreMutation = useMutation({
    mutationFn: (numeroMesa: number) =>
      api.post<ComandaOperacao>('/api/operacao/comandas', {
        pontoVendaId: pontoAtivo,
        tipo: 'MESA',
        identificador: String(numeroMesa),
        itens: [],
      }),
    onSuccess: (comanda) => {
      queryClient.invalidateQueries({ queryKey: ['operacao-comandas'] });
      navigate(`/operacao/comandas/${comanda.id}`);
    },
    onError: (err) => {
      if (err instanceof ApiError && err.status === 409 && typeof err.body?.comandaId === 'string') {
        navigate(`/operacao/comandas/${err.body.comandaId}`);
        return;
      }
      setGroupError(err instanceof ApiError ? err.message : 'Não foi possível abrir a mesa');
    },
  });

  const openGroupPayment = () => {
    setPaymentForm(createDefaultPaymentForm(totalGrupo));
    setGroupError('');
    setShowGroupPayment(true);
  };

  const handleGroupClose = () => {
    if (fecharGrupoEmAndamento.current) return;
    fecharGrupoEmAndamento.current = true;
    setGroupError('');
    const pagamentos = paymentForm.map((p) => ({
      forma: toPaymentForma(p),
      valor: parseCurrencyInput(p.valor),
    }));
    fecharGrupoMutation.mutate(pagamentos, {
      onSettled: () => {
        fecharGrupoEmAndamento.current = false;
      },
    });
  };

  useEffect(() => {
    if (comandaTab !== 'ABERTA') exitSelectMode();
  }, [comandaTab]);

  useEffect(() => {
    const mandanteId = searchParams.get('selecionar');
    if (!mandanteId || !isAbertas || !abertasTurno.some((c) => c.id === mandanteId)) return;
    setSelectMode(true);
    setSelectedIds([mandanteId]);
    const nextParams = new URLSearchParams(searchParams);
    nextParams.delete('selecionar');
    setSearchParams(nextParams, { replace: true });
  }, [abertasTurno, isAbertas, searchParams, setSearchParams]);

  if (caixaQuery.isLoading && !caixaSemResposta) return <Loading />;
  if (abertasQuery.isLoading && sessaoCaixaId) return <Loading />;
  if (fechadasQuery.isLoading && sessaoCaixaId) return <Loading />;

  // Com a lista vazia o próprio aviso traz o botão: flutuando, ele cobriria o texto.
  const botaoFlutuante = podeAbrirComanda && caixaAberto && !selectMode && (comandasFiltradas.length > 0 || Boolean(buscaComanda.trim()));
  const showPayBar = selectMode && selectedIds.length >= 2 && totalGrupo > 0;

  return (
    <div className={`space-y-4 ${showPayBar ? 'page-with-action-bar' : botaoFlutuante ? 'pb-20 md:pb-2' : 'pb-2'}`}>
      {selectMode ? (
        <header className="space-y-1">
          <div className="flex items-center justify-between gap-3">
            <button type="button" aria-label="Cancelar seleção" onClick={exitSelectMode} className="-ml-2 min-h-11 rounded-xl px-2 font-semibold text-brand-600 active:bg-brand-50">
              Cancelar
            </button>
            <span className="text-sm font-semibold text-ink-soft" aria-live="polite">
              {selectedIds.length === 1 ? '1 selecionada' : `${selectedIds.length} selecionadas`}
            </span>
          </div>
          <h1 className="page-title">Pagar juntas</h1>
          <p className="text-sm text-ink-muted">Toque nas comandas para marcar. Mínimo de 2.</p>
        </header>
      ) : (
      <header className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <h1 className="page-title">Comandas</h1>
        {podeAbrirComanda && !selectMode && (
          <div className="flex gap-2">
            <Link to="/operacao/comandas/venda-avulsa" data-onboarding-target="operacao-start-sale" className={`touch-btn-soft touch-btn-sm inline-flex min-h-11 items-center gap-1.5 ${!caixaAberto ? 'pointer-events-none opacity-50' : ''}`} aria-disabled={!caixaAberto} tabIndex={caixaAberto ? undefined : -1}>
              <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0 fill-current" aria-hidden="true"><path d="M13.2 1.8 4.9 13a1 1 0 0 0 .8 1.6h5l-.8 7.6 9.2-12a1 1 0 0 0-.8-1.6h-5.1l1-6a1 1 0 0 0-1.8-.8Z" /></svg>
              Venda avulsa
            </Link>
            <Link to="/operacao/comandas/nova" className={`touch-btn-primary touch-btn-sm inline-flex min-h-11 items-center gap-1.5 ${botaoFlutuante ? 'botao-flutuante' : ''} ${caixaAberto ? '' : 'pointer-events-none opacity-50'}`} aria-disabled={!caixaAberto} tabIndex={caixaAberto ? undefined : -1}>
              <IconPlus className="h-4 w-4 shrink-0" />
              Nova comanda
            </Link>
          </div>
        )}
      </header>
      )}

      {pontosVenda.length > 1 && (
        <div>
          <label className="label">Ponto de venda</label>
          <select
            className="input"
            value={pontoAtivo}
            onChange={(e) => {
              const nextParams = new URLSearchParams(searchParams);
              nextParams.set('pontoVendaId', e.target.value);
              setSearchParams(nextParams, { replace: true });
            }}
          >
            {pontosVenda.map((ponto) => (
              <option key={ponto.id} value={ponto.id}>
                {ponto.nome}
              </option>
            ))}
          </select>
        </div>
      )}

      {pontoAtivo && !selectMode && (
        <PainelCaixaOperacao
          pontoVendaId={pontoAtivo}
          compacto
          comandasAbertas={abertasQuery.isError ? null : abertasTurno.length}
        />
      )}

      {groupError && !showGroupPayment && <div className="alert-error">{groupError}</div>}
      {avisoError && <div className="alert-error" role="alert">{avisoError}</div>}

      {caixaAberto && exibirKpis && !selectMode && (
        <div className="grid grid-cols-3 gap-2 lg:grid-cols-6">
          <StatCard label="Comandas abertas" value={abertasQuery.isError ? '—' : String(resumo.comandasAbertas)} />
          <StatCard label="Comandas fechadas" value={fechadasQuery.isError ? '—' : String(resumo.comandasFechadas)} />
          <StatCard label="Vendas avulsas" value={fechadasQuery.isError ? '—' : String(resumo.vendasAvulsas)} />
          <StatCard label="Valor em aberto" value={abertasQuery.isError ? '—' : formatCurrency(resumo.valorAberto)} />
          <StatCard label="Vendas encerradas" value={fechadasQuery.isError ? '—' : formatCurrency(resumo.valorFechado)} />
          <StatCard label="Receita avulsa" value={fechadasQuery.isError ? '—' : formatCurrency(resumo.receitaAvulsa)} />
        </div>
      )}

      {false && resumo.comandasAbertas >= 2 && (
        selectMode ? (
          <button
            type="button"
            onClick={exitSelectMode}
            className="touch-btn-secondary flex w-full items-center gap-3 min-h-[3.75rem] rounded-2xl px-4 py-3 active:scale-[0.98] transition-transform"
          >
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-current/10 text-2xl leading-none">
              ×
            </span>
            <span className="flex min-w-0 flex-col items-start text-left">
              <span className="text-base font-bold leading-tight">Cancelar seleção</span>
              <span className="text-sm font-normal text-ink-muted leading-snug">
                {selectedIds.length > 0
                  ? `${selectedIds.length} comanda(s) marcada(s) · toque para voltar ao normal`
                  : 'Toque nas comandas abaixo para marcar · mínimo 2 para pagar juntas'}
              </span>
            </span>
          </button>
        ) : (
          <button
            type="button"
            onClick={() => {
              setSelectMode(true);
              setGroupError('');
            }}
            className="flex w-full items-center gap-3 min-h-[3.75rem] rounded-2xl bg-brand-600 text-on-brand px-4 py-3 shadow-lg shadow-brand-600/25 ring-2 ring-brand-200/50 active:scale-[0.98] transition-transform"
          >
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-current/5 text-xl leading-none">
              ✓
            </span>
            <span className="flex min-w-0 flex-col items-start text-left">
              <span className="text-base font-bold leading-tight">Selecionar comandas</span>
              <span className="text-sm font-normal leading-snug">
                Pague 2 ou mais comandas juntas em um único pagamento
              </span>
            </span>
          </button>
        )
      )}

      <section className="comandas-lista space-y-3">
        {!selectMode && <div className="segmented-control w-full">
          <button
            type="button"
            data-testid="comandas-abertas-tab"
            onClick={() => setComandaTab('ABERTA')}
            className={`segmented-control-btn ${
              isAbertas ? 'segmented-control-btn-active' : 'segmented-control-btn-inactive'
            }`}
          >
            Abertas ({abertasQuery.isError ? '—' : resumo.comandasAbertas})
          </button>
          <button
            type="button"
            data-testid="comandas-fechadas-tab"
            onClick={() => setComandaTab('FECHADA')}
            className={`segmented-control-btn ${
              !isAbertas ? 'segmented-control-btn-active' : 'segmented-control-btn-inactive'
            }`}
          >
            Fechadas ({fechadasQuery.isError ? '—' : resumo.comandasFechadas})
          </button>
        </div>}

        <ComandasBuscaInput
          value={buscaComanda}
          onChange={setBuscaComanda}
          placeholder="Buscar nº, mesa, ficha ou apelido..."
        />

        <div className={`grid gap-2.5 ${colunaUnica ? '' : 'grid-cols-2'}`}>
          {comandasFiltradas.map(({ mesa, comanda }) => {
            const livre = !comanda;
            const mesaOcupada = mesa != null && comanda != null;
            const isSelected = comanda ? selectedIds.includes(comanda.id) : false;
            const valor = comanda?.total ?? 0;
            const detalhe = comanda ? detalheComanda(comanda) : null;
            const titulo = comanda ? rotuloComanda(comanda) : `Mesa ${mesa!.numero}`;
            const pedidosProntosParaAvisar = comanda && isAbertas && !selectMode &&
              contexto.whatsappPedidoProntoEnabled &&
              Boolean(comanda.cliente?.telefone)
              ? comanda.pedidos.filter((pedido) =>
                  // O aviso fica na tela da estação quando ela está configurada para isso.
                  !(estacaoDoPedido(pedido) === 'BAR' ? contexto.whatsappPedidoProntoNoBar : contexto.whatsappPedidoProntoNaCozinha) &&
                  pedido.status === 'PRONTO' &&
                  !pedido.clienteAvisadoEm &&
                  pedido.itens.some((item) =>
                    item.exigePreparo && !item.cancelamentoPendenteEm && !item.canceladoEm,
                  ),
              )
              : [];
            const botoesAvisoCliente = pedidosProntosParaAvisar.map((pedido) => {
              const jaAbriuWhatsApp = avisoWhatsAppAbertoId === pedido.id;
              const aguardandoSalvar = marcarClienteAvisado.isPending &&
                marcarClienteAvisado.variables?.pedidoId === pedido.id;
              return (
                <button
                  key={pedido.id}
                  type="button"
                  disabled={marcarClienteAvisado.isPending}
                  aria-label={jaAbriuWhatsApp
                    ? `Confirmar envio da mensagem da senha ${pedido.numero}`
                    : `Avisar cliente pelo WhatsApp, senha ${pedido.numero}`}
                  title={jaAbriuWhatsApp ? 'Confirmar envio' : `Avisar cliente · senha ${pedido.numero}`}
                  className={`inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border p-0 transition-colors disabled:opacity-50 ${
                    jaAbriuWhatsApp
                      ? 'border-brand-500/40 bg-brand-600 text-on-brand hover:bg-brand-500'
                      : 'border-success/40 bg-success text-surface hover:bg-success/90'
                  }`}
                  onClick={() => {
                    if (jaAbriuWhatsApp) {
                      marcarClienteAvisado.mutate({ comandaId: comanda!.id, pedidoId: pedido.id });
                      return;
                    }
                    const url = linkWhatsAppPedidoPronto({
                      telefone: comanda!.cliente?.telefone,
                      clienteNome: comanda!.cliente?.nome ?? titulo,
                      numeroPedido: pedido.numero,
                      nomeEmpresa: cervejaria?.nome ?? 'nossa empresa',
                    });
                    if (!url) return;
                    setAvisoError('');
                    window.sessionStorage.setItem(avisoWhatsAppStorageKey, pedido.id);
                    setAvisoWhatsAppAbertoId(pedido.id);
                    navegarParaWhatsApp(url);
                  }}
                >
                  {jaAbriuWhatsApp ? (
                    <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="m5 12 4 4L19 6" />
                    </svg>
                  ) : <IconWhatsApp className="h-6 w-6" />}
                  <span className="sr-only">{aguardandoSalvar ? 'Confirmando envio...' : jaAbriuWhatsApp ? 'Confirmar envio' : `Avisar cliente, senha ${pedido.numero}`}</span>
                </button>
              );
            });
            const abrirComanda = () => {
              if (livre) {
                if (caixaAberto) abrirMesaLivreMutation.mutate(mesa!.numero);
                return;
              }
              if (selectMode && comanda) {
                toggleSelection(comanda.id);
                return;
              }
              navigate(`/operacao/comandas/${comanda!.id}`);
            };
            return (
              <div
                key={comanda?.id ?? `mesa-livre-${mesa!.numero}`}
                onClick={(event) => {
                  if ((event.target as HTMLElement).closest('button')) return;
                  abrirComanda();
                }}
                className={`card-touch @container relative w-full !min-h-16 !px-3.5 !py-2.5 ${livre ? 'border-dashed border-success/40 bg-success-soft' : ''} ${mesaOcupada ? 'operacao-mesa-ocupada' : ''} ${
                  !livre && comanda && precisaServir(comanda.id) ? 'comanda-servir-alerta' : ''
                } ${
                  selectMode
                    ? isSelected
                      ? 'opcao-escolhida'
                      : 'hover:border-brand-400/30'
                    : 'hover:border-brand-400/30'
                }`}
              >
                <div className={`flex min-h-11 min-w-0 items-center gap-2 ${colunaUnica ? '' : 'comanda-card-duas-colunas'}`}>
                  {selectMode && !livre && (
                    <span
                      className={`comanda-card-select flex h-6 w-6 shrink-0 items-center justify-center rounded-md border-2 ${
                        isSelected ? 'border-brand-600 bg-brand-600 text-on-brand' : 'border-line bg-surface'
                      }`}
                      aria-hidden
                    >
                      {isSelected ? '✓' : ''}
                    </span>
                  )}
                  <div className="comanda-card-main min-w-0 flex-1">
                  {/* O botão cobre o cartão inteiro (comanda-card-abrir); o detalhe fica fora dele para o nome do clique na trilha não mudar. */}
                  <button
                    type="button"
                    onClick={abrirComanda}
                    disabled={livre && (!caixaAberto || abrirMesaLivreMutation.isPending)}
                    className="comanda-card-abrir flex w-full min-w-0 items-center text-left focus-visible:outline-none"
                  >
                    <h3 className={`flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1 whitespace-nowrap font-bold leading-tight text-ink ${colunaUnica ? 'text-[clamp(0.8125rem,5cqi,1.0625rem)]' : 'text-[clamp(0.875rem,5.5cqi,1.05rem)]'}`}>
                      <span className="flex min-w-0 max-w-full">
                        {comanda?.numero != null && <span className="mr-1 shrink-0 text-orange-dark">{comanda.numero} —</span>}
                        <span className="min-w-0 truncate">{titulo}</span>
                      </span>
                      {comanda && precisaServir(comanda.id) && (
                        <span
                          className="relative shrink-0 rounded-full bg-orange-soft px-2 py-0.5 text-xs font-bold text-orange-dark"
                          title="Cliente pediu pelo portal — servir no balcão"
                        >
                          Servir
                        </span>
                      )}
                      {comanda?.solicitacaoPagamentoEm && <span className="relative shrink-0 rounded-full bg-orange-soft px-2 py-0.5 text-xs font-bold text-orange-dark" title="Cliente solicitou atendimento para pagamento">Solicitou pagamento</span>}
                    </h3>
                  </button>
                  {detalhe && (
                    <p className="mt-0.5 flex min-w-0 whitespace-nowrap text-[0.8125rem] leading-snug text-ink-muted">
                      {detalhe.cliente && <><span className="truncate">{detalhe.cliente}</span><span className="whitespace-pre"> · </span></>}
                      <span className="shrink-0">{detalhe.situacao}</span>
                    </p>
                  )}
                  </div>
                  <div className="comanda-card-notify relative flex shrink-0 items-center gap-1.5">
                    {/* Fora do botão: o nome do clique na trilha continua "Mesa N". */}
                    {livre && <span className="rounded-full bg-success-soft px-2 py-1 text-xs font-bold text-success">Livre</span>}
                    {botoesAvisoCliente}
                  </div>
                  <button
                    type="button"
                    onClick={abrirComanda}
                    disabled={livre && (!caixaAberto || abrirMesaLivreMutation.isPending)}
                    className="comanda-card-amount relative shrink-0 rounded-lg text-right focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
                  >
                    <span className="whitespace-nowrap font-bold tabular-nums text-ink text-[clamp(0.8125rem,4.6cqi,1.125rem)]">
                      {formatCurrency(valor)}
                    </span>
                  </button>
                  {colunaUnica && !selectMode && <IconChevronRight className="-ml-0.5 h-4 w-4 shrink-0 text-ink-faint" />}
                </div>
              </div>
            );
          })}
        </div>

        {caixaSemResposta && <div role="alert" className="alert-error">Nao foi possivel consultar o caixa. Tente novamente; isso nao confirma que o turno foi fechado.</div>}
        {erroConsultaComandas && <div role="alert" className="alert-error">Nao foi possivel consultar as comandas deste turno. Tente novamente; a lista e os contadores estao indisponiveis.</div>}
        {comandasFiltradas.length === 0 && !caixaSemResposta && !erroConsultaComandas && (
          <EmptyState
            icon={buscaComanda.trim() ? <IconSearch className="h-8 w-8" /> : <IconClipboard className="h-8 w-8" />}
            title={
              buscaComanda.trim()
                ? 'Nenhuma comanda encontrada'
                : isAbertas
                  ? 'Nenhuma comanda aberta neste turno'
                  : caixaAberto
                    ? 'Nenhuma comanda fechada neste turno'
                    : 'Turno encerrado'
            }
            description={
              buscaComanda.trim()
                ? 'Tente outro nome ou número.'
                : isAbertas
                  ? caixaAberto
                    ? 'Use o botão Nova comanda para abrir uma conta.'
                    : 'Abra o caixa para iniciar um novo turno.'
                  : caixaAberto
                    ? undefined
                    : 'Abra o caixa para começar a operar de novo.'
            }
            action={
              !buscaComanda.trim() && isAbertas ? (
                caixaAberto ? (
                  <Link to="/operacao/comandas/nova" className="touch-btn-primary touch-btn-sm inline-block">
                    Nova comanda
                  </Link>
                ) : (
                    <Link to="/operacao/comandas" className="touch-btn-primary touch-btn-sm inline-block">
                    Abrir caixa
                  </Link>
                )
              ) : undefined
            }
          />
        )}
      </section>

      {showPayBar && (
        <MobileActionBar>
          <button
            type="button"
            className="touch-btn-primary w-full"
            onClick={openGroupPayment}
            disabled={fecharGrupoMutation.isPending}
          >
            Pagar juntas ({selectedIds.length}) · {formatCurrency(totalGrupo)}
          </button>
        </MobileActionBar>
      )}

      <PaymentFormModal
        open={showGroupPayment}
        onClose={() => setShowGroupPayment(false)}
        title="Pagar comandas juntas"
        totalLabel="Total selecionado"
        total={totalGrupo}
        paymentForm={paymentForm}
        setPaymentForm={setPaymentForm}
        onConfirm={handleGroupClose}
        isPending={fecharGrupoMutation.isPending}
        headerExtra={groupError ? <div role="alert" className="alert-error text-sm">{groupError}</div> : undefined}
      />
    </div>
  );
}
