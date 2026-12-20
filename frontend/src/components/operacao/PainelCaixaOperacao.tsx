import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError, formatCurrency } from '../../lib/api';
import { Modal } from '../Modal';
import { Select } from '../Select';
import { CurrencyInput } from '../CurrencyInput';
import { formatCurrencyInputFromNumber, parseCurrencyInput } from '../../lib/currency';
import {
  FORMAS_PAGAMENTO,
  type CaixaResposta,
  type CardapioOperacao,
  type ContaPendenteOperacao,
  type ResumoCaixa,
  defaultTurnoCardapioForm,
  buildTurnoCardapioAbrirPayload,
  diaOperacionalQuery,
} from '../../lib/operacao';
import { usePollInterval } from '../../hooks/usePollInterval';
import { useOperacaoContexto } from '../../hooks/useOperacaoContexto';
import {
  TurnoCardapioFormFields,
  type TurnoCardapioFormState,
} from './TurnoCardapioFormFields';
import { OperacaoTurnoCardapioPanel } from './OperacaoTurnoCardapioPanel';
import { invalidateOnboardingReadiness } from '../../lib/onboarding';
import { IconCartao, IconDinheiro, IconEye, IconEyeOff, IconPix } from '../NavIcons';
import { OperacaoTurnoTapsPanel } from './OperacaoTurnoTapsPanel';
import type { Trailer } from '../../types';
import { useAuth } from '../../contexts/AuthContext';
import { cashOccurrenceQueryUrl, cashOccurrenceSelectionIsEligible, eligibleCashOccurrences, type CashOccurrenceOption } from '../../lib/cash-occurrences';
import { datetimeLocalSaoPauloToIso, formatDateTimeSaoPaulo, toDatetimeLocalSaoPaulo } from '../../lib/datetime-sp';

type Dialogo = 'nenhum' | 'abrir' | 'movimento' | 'correcao' | 'fechar' | 'cardapio' | 'encerrar-admin';
function dataCalendarioPt(data: string) {
  return new Date(`${data}T00:00:00.000Z`).toLocaleDateString('pt-BR', { timeZone: 'UTC' });
}

function diaSemanaPt(dia: number) {
  return ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'][dia] ?? '';
}

function LinhaResumo({ rotulo, valor, destaque = false }: { rotulo: string; valor: number; destaque?: boolean }) {
  return (
    <div className={`flex items-baseline justify-between py-1 ${destaque ? 'font-semibold' : ''}`}>
      <span className="text-sm text-ink-faint">{rotulo}</span>
      <span>{formatCurrency(valor)}</span>
    </div>
  );
}

function Diferenca({ valor }: { valor: number }) {
  if (valor === 0) return <span className="text-sm text-ink-faint">confere</span>;
  const positivo = valor > 0;
  return (
    <span className={`text-sm font-semibold ${positivo ? 'text-success' : 'text-danger'}`}>
      {positivo ? '+' : ''}
      {formatCurrency(valor)}
    </span>
  );
}

function IconeFechamento({ tipo }: { tipo: 'DINHEIRO' | 'PIX' | 'CARTAO_DEBITO' | 'CARTAO_CREDITO' | 'OBS' | 'DATA' | 'HORA' }) {
  const common = { className: 'h-5 w-5', viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, 'aria-hidden': true as const };
  if (tipo === 'DINHEIRO') return <svg {...common}><rect x="2.5" y="6" width="19" height="12" rx="2"/><circle cx="12" cy="12" r="3"/><path d="M6 9h.01M18 15h.01"/></svg>;
  if (tipo === 'PIX') return <svg {...common}><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><path d="M14 14h3v3h-3zM20 14v2m-3 4h2m1-1v2"/></svg>;
  if (tipo === 'OBS') return <svg {...common}><path d="M5 3h10l4 4v14H5z"/><path d="M14 3v5h5M8 12h8M8 16h8"/></svg>;
  if (tipo === 'DATA') return <svg {...common}><rect x="3.5" y="5" width="17" height="16" rx="2"/><path d="M7.5 3v4M16.5 3v4M3.5 9.5h17"/></svg>;
  if (tipo === 'HORA') return <svg {...common}><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></svg>;
  return <svg {...common}><rect x="2.5" y="4.5" width="19" height="15" rx="2"/><path d="M2.5 9h19M6.5 15h4"/></svg>;
}

interface Props {
  pontoVendaId: string;
  /** Na lista de comandas: painel compacto quando aberto. */
  compacto?: boolean;
  /** Contagem ao vivo da página de comandas; senão usa a API. */
  comandasAbertas?: number | null;
}

export function PainelCaixaOperacao({ pontoVendaId, compacto = false, comandasAbertas: comandasAbertasProp }: Props) {
  const queryClient = useQueryClient();
  const { canPermission, isDono, cervejaria } = useAuth();
  const { contexto } = useOperacaoContexto();
  const agendaCanonica = contexto.operationalSettingsSource === 'CANONICAL_PDV' && contexto.temAgenda !== false;
  const usaCardapio = contexto.ativo ? (contexto.usaCardapio ?? false) : false;
  const pollMs = usePollInterval(30_000);
  const [trocoInicial, setTrocoInicial] = useState(() => formatCurrencyInputFromNumber(100));
  const [dialogo, setDialogo] = useState<Dialogo>('nenhum');
  const [tipoMovimento, setTipoMovimento] = useState<'SANGRIA' | 'SUPRIMENTO'>('SANGRIA');
  const [valorMovimento, setValorMovimento] = useState('');
  const [obsMovimento, setObsMovimento] = useState('');
  const [movimentoParaCorrigir, setMovimentoParaCorrigir] = useState<ResumoCaixa['movimentos'][number] | null>(null);
  const [valorCorrigido, setValorCorrigido] = useState('');
  const [motivoCorrecao, setMotivoCorrecao] = useState('');
  const [autorizadorEmail, setAutorizadorEmail] = useState('');
  const [autorizadorSenha, setAutorizadorSenha] = useState('');
  const [historicoAberto, setHistoricoAberto] = useState<string | null>(null);
  const [contado, setContado] = useState<Record<string, string>>({});
  const [cobrarContagem, setCobrarContagem] = useState(false);
  const [obsFechamento, setObsFechamento] = useState('');
  const [fechadoEmData, setFechadoEmData] = useState('');
  const [fechadoEmHora, setFechadoEmHora] = useState('');
  const [motivoEncerramentoAdministrativo, setMotivoEncerramentoAdministrativo] = useState('');
  const [erro, setErro] = useState('');
  const [cardapioForm, setCardapioForm] = useState<TurnoCardapioFormState>(defaultTurnoCardapioForm);
  const [painelSuprimido, setPainelSuprimido] = useState(compacto);
  const [trailerId, setTrailerId] = useState('');
  const [ocorrenciaEscolha, setOcorrenciaEscolha] = useState<{ contexto: string; id: string; origem: 'sugestao' | 'explicita' | 'invalidada' } | null>(null);
  const [aberturaPendente, setAberturaPendente] = useState<{
    contexto: string;
    ocorrenciaId: string;
    trocoInicial: number;
    cardapioPayload: NonNullable<ReturnType<typeof buildTurnoCardapioAbrirPayload>>;
    cardapioResumo: string;
  } | null>(null);

  useEffect(() => {
    if (!agendaCanonica) {
      setOcorrenciaEscolha(null);
      setAberturaPendente(null);
    }
  }, [agendaCanonica]);

  const { data: trailers = [] } = useQuery({
    queryKey: ['operacao-trailers-tap'],
    queryFn: () => api.get<Trailer[]>('/api/trailers?ativo=true'),
    enabled: contexto.operationalSettingsSource === 'LEGACY' && contexto.tapsEnabled,
  });
  const trailerDoTurno = agendaCanonica ? '' : trailerId || (trailers.length === 1 ? trailers[0]?.id ?? '' : '');
  const precisaSelecionarTrailer = !agendaCanonica && contexto.tapsEnabled && trailers.length > 1 && !trailerDoTurno;

  const { data, isLoading: caixaLoading, isFetching: caixaFetching, isError: caixaUltimaFalhou, errorUpdateCount: caixaFalhas, refetch: consultarCaixa } = useQuery({
    queryKey: ['operacao-caixa', pontoVendaId],
    queryFn: () => api.get<CaixaResposta>(`/api/operacao/caixa?pontoVendaId=${pontoVendaId}`),
    enabled: Boolean(pontoVendaId),
    refetchInterval: pollMs,
  });
  // Enquanto nenhuma consulta respondeu, tentar de novo não apaga o aviso nem sugere caixa fechado.
  const caixaErro = caixaUltimaFalhou || (!data && caixaFalhas > 0);

  const diaOperacional = data?.diaOperacional ?? '';
  const contextoAgendamento = JSON.stringify([cervejaria?.id ?? '', pontoVendaId, diaOperacional]);
  const ocorrenciasQuery = useQuery({
    queryKey: ['operacao-caixa-ocorrencias', cervejaria?.id, pontoVendaId, diaOperacional],
    queryFn: () => api.get<{ ocorrencias: CashOccurrenceOption[] }>(cashOccurrenceQueryUrl(diaOperacional)),
    enabled: Boolean(agendaCanonica && cervejaria?.id && pontoVendaId && diaOperacional),
    refetchInterval: pollMs,
  });
  const ocorrenciasElegiveis = useMemo(
    () => eligibleCashOccurrences(ocorrenciasQuery.data?.ocorrencias ?? [], diaOperacional),
    [ocorrenciasQuery.data?.ocorrencias, diaOperacional],
  );
  const escolhaAtual = ocorrenciaEscolha?.contexto === contextoAgendamento ? ocorrenciaEscolha : null;
  const ocorrenciaId = escolhaAtual?.id ?? '';
  const ocorrenciaSelecionada = ocorrenciasElegiveis.find((ocorrencia) => ocorrencia.id === ocorrenciaId) ?? null;
  useEffect(() => {
    if (!agendaCanonica || !contextoAgendamento || ocorrenciasQuery.isLoading || ocorrenciasQuery.isFetching || ocorrenciasQuery.isError) return;
    setOcorrenciaEscolha((current) => {
      if (current?.contexto === contextoAgendamento) {
        if (!current.id || cashOccurrenceSelectionIsEligible(ocorrenciasQuery.data?.ocorrencias ?? [], current.id, diaOperacional)) return current;
        // A choice that became ineligible is cleared explicitly; do not silently
        // replace it with a different event that happens to be the only option.
        return { contexto: contextoAgendamento, id: '', origem: 'invalidada' };
      }
      return { contexto: contextoAgendamento, id: ocorrenciasElegiveis.length === 1 ? ocorrenciasElegiveis[0]!.id : '', origem: 'sugestao' };
    });
  }, [agendaCanonica, contextoAgendamento, ocorrenciasQuery.isLoading, ocorrenciasQuery.isFetching, ocorrenciasQuery.isError, ocorrenciasQuery.data?.ocorrencias, diaOperacional, ocorrenciasElegiveis]);
  useEffect(() => {
    if (!aberturaPendente) return;
    if (aberturaPendente.contexto !== contextoAgendamento || (ocorrenciasElegiveis.length > 1 && escolhaAtual?.origem !== 'explicita')) {
      setAberturaPendente(null);
      setDialogo('nenhum');
      return;
    }
    if (!ocorrenciasQuery.isLoading && !ocorrenciasQuery.isFetching && !ocorrenciasQuery.isError
      && aberturaPendente.ocorrenciaId
      && !cashOccurrenceSelectionIsEligible(ocorrenciasQuery.data?.ocorrencias ?? [], aberturaPendente.ocorrenciaId, diaOperacional)) {
      setOcorrenciaEscolha({ contexto: contextoAgendamento, id: '', origem: 'invalidada' });
      setAberturaPendente(null);
      setDialogo('nenhum');
      setErro('O agendamento selecionado mudou ou deixou de estar elegível. Confira a lista e tente novamente.');
    }
  }, [aberturaPendente, contextoAgendamento, ocorrenciasQuery.isLoading, ocorrenciasQuery.isFetching, ocorrenciasQuery.isError, ocorrenciasQuery.data?.ocorrencias, diaOperacional, ocorrenciasElegiveis.length, escolhaAtual?.origem]);

  const contasPendentesQuery = useQuery({
    queryKey: ['operacao-contas-pendentes'],
    queryFn: () => api.get<ContaPendenteOperacao[]>('/api/operacao/contas-pendentes'),
    enabled: Boolean(pontoVendaId) && canPermission('debt.receive'),
    refetchInterval: pollMs,
  });
  const temContaPendente = contasPendentesQuery.data?.some((conta) => conta.saldo > 0) ?? false;
  const classesContasPendentes = `touch-btn-secondary caixa-contas-pendentes-link${temContaPendente ? ' caixa-contas-pendentes-alerta' : ''}`;

  const sessao = data?.sessao ?? null;
  // Sanitized responses keep session metadata but omit financial aggregates.
  // Do not inspect stale cached values after a query error either.
  const exibeValoresCaixa = Boolean(sessao && !data?.valoresRestritos && !caixaErro && !caixaFetching);
  const diaTurnoSessao = sessao?.diaOperacional.slice(0, 10);
  const turnoDeOutroDia = sessao?.status === 'ABERTO' && Boolean(diaTurnoSessao && diaTurnoSessao < diaOperacionalQuery());
  const ocorrencia = sessao?.ocorrencia;
  const textoOcorrencia = ocorrencia && [
    ocorrencia.nome,
    ocorrencia.data !== diaTurnoSessao && dataCalendarioPt(ocorrencia.data),
    ocorrencia.agenda ? `semanal (${diaSemanaPt(ocorrencia.agenda.diaSemana)})` : 'avulsa',
  ].filter(Boolean).join(' · ');
  const abertura = sessao ? new Date(sessao.abertoEm) : null;
  const horaAbertura = abertura?.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  const quandoAbriu = turnoDeOutroDia ? `em ${abertura?.toLocaleDateString('pt-BR')} às ${horaAbertura}` : `desde ${horaAbertura}`;
  // Uma frase só para o caixa aberto. Com o painel ou o cartão restrito na tela, ela vai dentro dele.
  const painelCompactoAberto = compacto && exibeValoresCaixa && !painelSuprimido;
  const situacaoForaDoCartao = sessao?.status === 'ABERTO' && !caixaErro && !data?.valoresRestritos && !painelCompactoAberto;
  const frasesDaSituacao = (inicio: string) => (
    <>
      <strong>{inicio}{quandoAbriu}</strong>
      {turnoDeOutroDia && <span><i> · </i>turno ainda em andamento</span>}
      {textoOcorrencia && <span data-testid="caixa-contexto-ocorrencia"><i> · </i>{textoOcorrencia}</span>}
    </>
  );
  useEffect(() => {
    if (compacto) setPainelSuprimido(sessao?.status === 'ABERTO');
  }, [compacto, sessao?.status, sessao?.abertoEm]);

  const comandasAbertas = comandasAbertasProp === undefined ? data?.comandasAbertas ?? 0 : comandasAbertasProp;
  const pedidosCozinhaPendentes = data?.pedidosCozinhaPendentes ?? 0;
  const bloqueioFechamento =
    comandasAbertas === null || comandasAbertas > 0 || pedidosCozinhaPendentes > 0;
  const motivoBloqueioFechamento =
    comandasAbertas === null
      ? null
      : comandasAbertas > 0
        ? `Há ${comandasAbertas === 1 ? '1 comanda aberta' : `${comandasAbertas} comandas abertas`}. Feche ou cancele antes de encerrar o turno.`
        : pedidosCozinhaPendentes > 0
          ? `Há ${pedidosCozinhaPendentes === 1 ? '1 pedido pendente' : `${pedidosCozinhaPendentes} pedidos pendentes`} na cozinha. Finalize ou cancele antes de encerrar o turno.`
          : null;
  const cardapioAbrirPayload = buildTurnoCardapioAbrirPayload(cardapioForm);
  const cardapiosAberturaQuery = useQuery({
    queryKey: ['operacao-cardapios', 'ativo'],
    queryFn: () => api.get<CardapioOperacao[]>('/api/operacao/cardapios?ativo=true'),
  });
  const cardapioResumo = cardapioForm.cardapioModo === 'salvo'
    ? cardapiosAberturaQuery.data?.find((cardapio) => cardapio.id === cardapioForm.cardapioId)?.nome ?? 'Cardápio salvo'
    : cardapioForm.cardapioModo === 'montar' ? `Cardápio montado · ${cardapioForm.produtoIds.length} produto(s)` : 'Não selecionado';
  // Em branco só vale zero onde nada era esperado; no resto, quem fecha precisa dizer que é zero.
  // Sem cash.values.read o servidor não manda os valores (e essa pessoa não fecha o caixa).
  const contagensFaltando = !sessao || data?.valoresRestritos ? [] : ([
    ['dinheiro', sessao.gaveta.esperadoDinheiro],
    ['pix', sessao.esperado.pix],
    ['debito', sessao.esperado.cartaoDebito],
    ['credito', sessao.esperado.cartaoCredito],
  ] as const).filter(([chave, esperado]) => !contado[chave] && esperado !== 0).map(([chave]) => chave as string);
  const diferencaFechamento = exibeValoresCaixa && sessao ?
    parseCurrencyInput(contado.dinheiro ?? '') - sessao.gaveta.esperadoDinheiro
    + parseCurrencyInput(contado.pix ?? '') - sessao.esperado.pix
    + parseCurrencyInput(contado.debito ?? '') - sessao.esperado.cartaoDebito
    + parseCurrencyInput(contado.credito ?? '') - sessao.esperado.cartaoCredito
    : undefined;

  const invalidar = () => {
    queryClient.invalidateQueries({ queryKey: ['operacao-caixa', pontoVendaId] });
  };

  const abrir = useMutation({
    mutationFn: () => {
      if (!aberturaPendente || aberturaPendente.contexto !== contextoAgendamento) throw new Error('O contexto do caixa mudou. Confira os dados e abra novamente.');
      if (!aberturaConfirmacaoValida) throw new Error('A confirmação do agendamento precisa ser atualizada antes de abrir o caixa.');
      return api.post<ResumoCaixa>('/api/operacao/caixa/abrir', {
        pontoVendaId,
        trailerId: trailerDoTurno || undefined,
        ...(agendaCanonica && aberturaPendente.ocorrenciaId ? { ocorrenciaId: aberturaPendente.ocorrenciaId } : {}),
        trocoInicial: aberturaPendente.trocoInicial,
        ...aberturaPendente.cardapioPayload,
      });
    },
    onSuccess: () => {
      setDialogo('nenhum');
      setAberturaPendente(null);
      invalidar();
      invalidateOnboardingReadiness(queryClient);
      queryClient.invalidateQueries({ queryKey: ['operacao-comandas'] });
      queryClient.invalidateQueries({ queryKey: ['operacao-produtos-operacionais', pontoVendaId] });
      queryClient.invalidateQueries({ queryKey: ['operacao-turno-cardapio', pontoVendaId] });
      setCardapioForm(defaultTurnoCardapioForm());
      setOcorrenciaEscolha(null);
      setErro('');
    },
    onError: (err) => setErro(err instanceof ApiError ? err.message : 'Não foi possível abrir o caixa'),
  });

  const movimento = useMutation({
    mutationFn: () =>
      api.post<ResumoCaixa>('/api/operacao/caixa/movimentos', {
        pontoVendaId,
        tipo: tipoMovimento,
        valor: parseCurrencyInput(valorMovimento),
        observacao: obsMovimento.trim() || undefined,
      }),
    onSuccess: () => {
      invalidar();
      setDialogo('nenhum');
      setValorMovimento('');
      setObsMovimento('');
      setErro('');
    },
    onError: (err) => setErro(err instanceof ApiError ? err.message : 'Não foi possível registrar o movimento'),
  });

  const fechar = useMutation({
    mutationFn: () =>
      api.post<ResumoCaixa>('/api/operacao/caixa/fechar', {
        pontoVendaId,
        contadoDinheiro: parseCurrencyInput(contado.dinheiro ?? '0'),
        contadoPix: parseCurrencyInput(contado.pix ?? '0'),
        contadoCartaoDebito: parseCurrencyInput(contado.debito ?? '0'),
        contadoCartaoCredito: parseCurrencyInput(contado.credito ?? '0'),
        observacaoFechamento: obsFechamento.trim() || undefined,
        fechadoEm:
          fechadoEmData && fechadoEmHora
            ? datetimeLocalSaoPauloToIso(`${fechadoEmData}T${fechadoEmHora}`)
            : undefined,
      }),
    onSuccess: () => {
      invalidar();
      queryClient.invalidateQueries({ queryKey: ['operacao-comandas'] });
      setDialogo('nenhum');
      setErro('');
    },
    onError: (err) => setErro(err instanceof ApiError ? err.message : 'Não foi possível fechar o caixa'),
  });

  const encerrarAdministrativamente = useMutation({
    mutationFn: () => {
      if (!sessao) throw new Error('Sessão não encontrada');
      return api.post<{ sessaoId: string; idempotente: boolean }>(
        `/api/operacao/caixa/sessoes/${sessao.id}/encerramento-administrativo`,
        { motivo: motivoEncerramentoAdministrativo.trim() },
      );
    },
    onSuccess: () => {
      invalidar();
      setDialogo('nenhum');
      setMotivoEncerramentoAdministrativo('');
      setErro('');
    },
    onError: (err) => setErro(err instanceof ApiError ? err.message : 'Não foi possível encerrar administrativamente'),
  });

  const corrigir = useMutation({
    mutationFn: () => {
      if (!movimentoParaCorrigir) throw new Error('Movimento não selecionado');
      return api.post<ResumoCaixa>(`/api/operacao/caixa/movimentos/${movimentoParaCorrigir.id}/corrigir`, {
        pontoVendaId,
        valorCorrigido: parseCurrencyInput(valorCorrigido),
        motivo: motivoCorrecao.trim(),
        autorizadorEmail: autorizadorEmail.trim(),
        autorizadorSenha,
      });
    },
    onSuccess: () => {
      invalidar();
      setDialogo('nenhum');
      setMovimentoParaCorrigir(null);
      setValorCorrigido('');
      setMotivoCorrecao('');
      setAutorizadorEmail('');
      setAutorizadorSenha('');
      setErro('');
    },
    onError: (err) => setErro(err instanceof ApiError ? err.message : 'Não foi possível corrigir o movimento'),
  });

  const abrirDialogoFechar = () => {
    if (bloqueioFechamento) return;
    // The operator must count what's physically present; pre-filling expected
    // values can silently conceal a cash/card reconciliation discrepancy.
    setContado({ dinheiro: '', pix: '', debito: '', credito: '' });
    setCobrarContagem(false);
    setObsFechamento('');
    const agoraLocal = toDatetimeLocalSaoPaulo();
    const [dataAgora, horaAgora] = agoraLocal.split('T');
    setFechadoEmData(dataAgora ?? '');
    setFechadoEmHora(horaAgora ?? '');
    setErro('');
    setDialogo('fechar');
  };

  const consultaAgendamentoPronta = !agendaCanonica || Boolean(diaOperacional && !ocorrenciasQuery.isLoading && !ocorrenciasQuery.isFetching && !ocorrenciasQuery.isError);
  const selecaoAgendamentoValida = !agendaCanonica || !ocorrenciaId || cashOccurrenceSelectionIsEligible(ocorrenciasQuery.data?.ocorrencias ?? [], ocorrenciaId, diaOperacional);
  const aberturaConfirmacaoValida = Boolean(aberturaPendente
    && aberturaPendente.contexto === contextoAgendamento
    && aberturaPendente.ocorrenciaId === (agendaCanonica ? ocorrenciaId : '')
    && consultaAgendamentoPronta
    && selecaoAgendamentoValida
    && (!aberturaPendente.ocorrenciaId || cashOccurrenceSelectionIsEligible(ocorrenciasQuery.data?.ocorrencias ?? [], aberturaPendente.ocorrenciaId, diaOperacional)));
  const escolhaAgendamentoCompleta = !agendaCanonica || ocorrenciasElegiveis.length <= 1 || escolhaAtual?.origem === 'explicita';
  const podeAbrir = Boolean(cardapioAbrirPayload && !abrir.isPending && !precisaSelecionarTrailer && consultaAgendamentoPronta && selecaoAgendamentoValida && escolhaAgendamentoCompleta);
  const abrirDialogoConfirmacao = () => {
    if (!podeAbrir || !cardapioAbrirPayload) return;
    setErro('');
    setAberturaPendente({
      contexto: contextoAgendamento,
      ocorrenciaId: agendaCanonica ? ocorrenciaId : '',
      trocoInicial: parseCurrencyInput(trocoInicial),
      cardapioPayload: cardapioAbrirPayload,
      cardapioResumo,
    });
    setDialogo('abrir');
  };

  if (!pontoVendaId) return null;

  const seletorTrailer = !agendaCanonica && contexto.tapsEnabled && trailers.length > 0 ? (
    <div className="rounded-xl border border-line bg-surface-lighter/60 p-3">
      <label className="label">Trailer dos Taps neste turno</label>
      <select className="input" value={trailerDoTurno} onChange={(event) => setTrailerId(event.target.value)}>
        <option value="">Sem trailer de Tap</option>
        {trailers.map((trailer) => <option key={trailer.id} value={trailer.id}>{trailer.nome}{trailer.identificador ? ` (${trailer.identificador})` : ''}</option>)}
      </select>
      {precisaSelecionarTrailer && <p className="mt-2 text-sm text-orange-dark">Selecione o trailer para abrir o turno com as Taps corretas.</p>}
      <p className="mt-1 text-xs text-ink-faint">A seleção define quais Taps poderão ser usados neste turno.</p>
    </div>
  ) : null;

  const seletorOcorrencia = agendaCanonica ? (
    <div className="space-y-1.5">
      <label className="label" htmlFor="operacao-ocorrencia">Agendamento de hoje</label>
      <p className="text-sm text-ink-muted">O agendamento confirmado ficará vinculado a este novo turno e às comandas abertas nele.</p>
      {!diaOperacional ? (
        <p role="status" className="text-sm text-ink-faint">Consultando o dia operacional do caixa…</p>
      ) : ocorrenciasQuery.isLoading ? (
        <p role="status" className="text-sm text-ink-faint">Carregando agendamentos de hoje…</p>
      ) : ocorrenciasQuery.isError ? (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 text-sm text-danger">
          <span>Não foi possível carregar os agendamentos. Resolva a consulta antes de abrir o caixa.</span>
          <button type="button" className="touch-btn-secondary touch-btn-sm" onClick={() => void ocorrenciasQuery.refetch()}>Tentar novamente</button>
        </div>
      ) : (
        <>
          <Select id="operacao-ocorrencia" value={ocorrenciaId}
            disabled={ocorrenciasQuery.isFetching}
            onChange={(id) => setOcorrenciaEscolha({ contexto: contextoAgendamento, id, origem: 'explicita' })}
            options={[
              { value: '', label: 'Abrir sem agendamento' },
              ...ocorrenciasElegiveis.map((ocorrencia) => ({
                value: ocorrencia.id,
                label: ocorrencia.nome,
                description: dataCalendarioPt(ocorrencia.data) + ' · ' + (ocorrencia.horaInicio ?? 'horário a confirmar') + (ocorrencia.horaFim ? '–' + ocorrencia.horaFim : ''),
              })),
            ]}
          />
          {ocorrenciaSelecionada && escolhaAtual?.origem === 'sugestao' && <p role="status" className="text-sm text-ink-muted">Sugestão: {ocorrenciaSelecionada.nome}. Confira o agendamento na confirmação antes de abrir.</p>}
          {ocorrenciasElegiveis.length === 0 && <p className="text-sm text-ink-faint">Nenhum agendamento para hoje</p>}
          {ocorrenciasElegiveis.length > 0 && !ocorrenciaId && <p className="text-sm text-ink-muted">Escolha um agendamento ou selecione “Abrir sem agendamento”.</p>}
          {ocorrenciaId && ocorrenciaSelecionada && escolhaAtual?.origem === 'explicita' && <p className="text-sm text-ink-muted">Selecionado: {ocorrenciaSelecionada.nome} · {dataCalendarioPt(ocorrenciaSelecionada.data)} · {ocorrenciaSelecionada.horaInicio ?? 'horário a confirmar'}{ocorrenciaSelecionada.horaFim ? `–${ocorrenciaSelecionada.horaFim}` : ''}</p>}
          {!ocorrenciaId && escolhaAtual?.origem === 'explicita' && ocorrenciasElegiveis.length > 0 && <p role="status" className="rounded-lg border border-line bg-surface p-3 text-sm text-ink-muted">Você escolheu abrir sem agendamento.</p>}
          {!ocorrenciaId && escolhaAtual?.origem === 'invalidada' && <p role="status" className="rounded-lg border border-orange/40 bg-orange-soft p-3 text-sm text-orange-dark">O agendamento escolhido deixou de estar disponível. Escolha outro ou abra sem agendamento.</p>}
        </>
      )}
    </div>
  ) : null;

  return (
    <>
      {caixaErro && (
        <div role="alert" className="alert-error flex flex-wrap items-center justify-between gap-3">
          <span>Nao foi possivel consultar o caixa. Verifique a conexao e tente novamente; a ausencia de resposta nao confirma que o caixa esta fechado.</span>
          <button type="button" className="touch-btn-secondary touch-btn-sm" onClick={() => void consultarCaixa()}>Tentar novamente</button>
        </div>
      )}
      {sessao && caixaFetching && !caixaErro && (
        <div role="status" className="caixa-atualizando">
          Atualizando dados do caixa. Os valores financeiros ficam ocultos durante a consulta.
        </div>
      )}
      {!sessao && !caixaErro && !caixaLoading && (
        <section className="card caixa-abrir space-y-5">
          <header>
            <h2 className="text-lg font-bold">Caixa do dia</h2>
            <p className="mt-1 text-sm leading-relaxed text-ink-muted">Abra um turno de caixa para registrar comandas e vendas. Você pode fechar e abrir de novo no mesmo dia.</p>
          </header>

          {erro && <div className="alert-error">{erro}</div>}

          {seletorOcorrencia}

          <div className="space-y-1.5">
            <label className="label" htmlFor="troco-inicial">Troco inicial</label>
            <CurrencyInput id="troco-inicial" className="input text-base font-semibold" value={trocoInicial} onChange={setTrocoInicial} aria-label="Troco inicial em reais" />
            <p className="text-sm text-ink-muted">Dinheiro na gaveta para começar o turno.</p>
          </div>

          <TurnoCardapioFormFields form={cardapioForm} setForm={setCardapioForm} />
          {agendaCanonica && contexto.tapsEnabled && canPermission('taps.operate') && <p className="text-sm text-ink-muted">A montagem do chope deste turno fica disponível depois que o caixa for aberto.</p>}
          {seletorTrailer}

          <div className="space-y-2.5 pt-1">
            {canPermission('cash.open') && <button type="button" className="touch-btn-primary flex min-h-13 w-full items-center justify-center text-base font-bold" disabled={!podeAbrir} data-audit="operacao-caixa-abrir" data-onboarding-target="operacao-open-cash" onClick={abrirDialogoConfirmacao}>Abrir caixa</button>}
            {canPermission('debt.receive') && <Link to="/operacao/contas-pendentes" className={`${classesContasPendentes} flex min-h-12 w-full items-center justify-center text-center`} aria-label={temContaPendente ? 'Contas pendentes: há valores aguardando recebimento' : 'Contas pendentes'}>Contas pendentes</Link>}
          </div>
        </section>
      )}

      {sessao?.status === 'FECHADO' && textoOcorrencia && (
        <p className="text-sm text-ink-muted" data-testid="caixa-contexto-ocorrencia">{textoOcorrencia}</p>
      )}

      {situacaoForaDoCartao && (
        <div className="caixa-situacao">
          <span className="caixa-situacao-ponto" aria-hidden />
          <p data-testid={turnoDeOutroDia ? 'caixa-turno-anterior' : 'caixa-situacao'}>{frasesDaSituacao('Caixa aberto ')}</p>
          {compacto && exibeValoresCaixa && (
            <button
              type="button"
              className="icon-btn-ghost"
              aria-label="Mostrar painel do caixa"
              title="Mostrar painel do caixa"
              onClick={() => setPainelSuprimido(false)}
            >
              <IconEye className="h-5 w-5" />
            </button>
          )}
        </div>
      )}

      {sessao?.status === 'ABERTO' && data?.valoresRestritos && (
        <div className="card flex flex-wrap items-center justify-between gap-3">
          <div><h2 className="font-semibold">Caixa aberto</h2><p className="caixa-situacao-no-cartao">{frasesDaSituacao('')}</p><p className="text-sm text-ink-muted">Os valores financeiros estão restritos à sua permissão.</p></div>
          <div className="flex flex-wrap gap-2">
            {canPermission('cash.movement.write') && <>
              {canPermission('cash.movement.write') && <button type="button" className="touch-btn-secondary touch-btn-sm" onClick={() => { setTipoMovimento('SUPRIMENTO'); setErro(''); setDialogo('movimento'); }}>Suprimento</button>}
              {canPermission('cash.movement.write') && <button type="button" className="touch-btn-secondary touch-btn-sm" onClick={() => { setTipoMovimento('SANGRIA'); setErro(''); setDialogo('movimento'); }}>Sangria</button>}
            </>}
            {canPermission('cash.close') && canPermission('cash.values.read') && <button type="button" className="touch-btn-soft" disabled={bloqueioFechamento} onClick={abrirDialogoFechar}>Fechar caixa</button>}
          </div>
          {motivoBloqueioFechamento && canPermission('cash.close') && (
            <p className="w-full text-sm text-orange-dark">{motivoBloqueioFechamento}</p>
          )}
        </div>
      )}

      {sessao?.status === 'ABERTO' && compacto && exibeValoresCaixa && !painelSuprimido && (
        <div className="card grid gap-5 border-brand-600/30 p-4 sm:p-5 lg:grid-cols-[minmax(0,1fr)_minmax(360px,1.2fr)] lg:items-center lg:gap-7">
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div><h2 className="text-xl font-bold">Caixa aberto</h2><p className="caixa-situacao-no-cartao">{frasesDaSituacao('')}</p></div>
              <div className="flex shrink-0 items-center gap-2">
                <span className="inline-flex items-center gap-2 rounded-full border border-success/40 bg-success-soft px-3 py-1.5 text-xs font-semibold text-success"><span className="h-2 w-2 rounded-full bg-success" />Em operação</span>
                <button
                  type="button"
                  className="icon-btn-ghost"
                  aria-label="Suprimir painel do caixa"
                  title="Suprimir painel do caixa"
                  onClick={() => setPainelSuprimido(true)}
                >
                  <IconEyeOff className="h-5 w-5" />
                </button>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <div className="rounded-xl border border-line bg-surface-lighter/70 px-3 py-2.5"><p className="text-xs text-ink-muted">Gaveta</p><strong className="mt-0.5 block text-lg font-bold tabular-nums">{formatCurrency(sessao.gaveta.esperadoDinheiro)}</strong></div>
              <div className="rounded-xl border border-line bg-surface-lighter/70 px-3 py-2.5"><p className="text-xs text-ink-muted">Recebido</p><strong className="mt-0.5 block text-lg font-bold tabular-nums">{formatCurrency(sessao.esperado.totalVendas)}</strong></div>
            </div>
          </div>

          <div className="space-y-2.5 lg:border-l lg:border-line lg:pl-6">
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {canPermission('cash.movement.write') && <button type="button" className="touch-btn-secondary touch-btn-sm" onClick={() => { setTipoMovimento('SUPRIMENTO'); setErro(''); setDialogo('movimento'); }}>Suprimento</button>}
              {canPermission('cash.movement.write') && <button type="button" className="touch-btn-secondary touch-btn-sm" onClick={() => { setTipoMovimento('SANGRIA'); setErro(''); setDialogo('movimento'); }}>Sangria</button>}
              {usaCardapio && canPermission('catalog.shift.manage') && <button type="button" className="touch-btn-secondary touch-btn-sm" onClick={() => { setErro(''); setDialogo('cardapio'); }}>Editar cardápio do turno</button>}
              {canPermission('debt.receive') && <Link to="/operacao/contas-pendentes" className={`${classesContasPendentes} touch-btn-sm flex items-center justify-center text-center leading-tight`} aria-label={temContaPendente ? 'Contas pendentes: há valores aguardando recebimento' : 'Contas pendentes'}>Contas pendentes</Link>}
            </div>
            {erro && !dialogo && <div className="alert-error">{erro}</div>}
            {motivoBloqueioFechamento && canPermission('cash.close') && (
              <p className="text-sm text-orange-dark">{motivoBloqueioFechamento}</p>
            )}
            {canPermission('cash.close') && canPermission('cash.values.read') && <button type="button" className="touch-btn-soft w-full disabled:opacity-50" disabled={bloqueioFechamento} onClick={abrirDialogoFechar} data-audit="operacao-caixa-fechar">Fechar caixa</button>}
          </div>
        </div>
      )}

      {sessao?.status === 'ABERTO' && !compacto && exibeValoresCaixa && (
        <>
          <section className="space-y-5">
            <h2 className="sr-only">Caixa aberto</h2>

            <div>
              <p className="text-sm text-ink-muted">Recebido no turno</p>
              <p className="text-4xl font-extrabold tracking-tight tabular-nums text-ink">{formatCurrency(sessao.esperado.totalVendas)}</p>
            </div>

            <div className="grid gap-5 lg:grid-cols-2 lg:items-start">
            <div className="space-y-2">
              <h3 className="caixa-rotulo">Recebimentos por forma</h3>
              <ul className="caixa-lista">
                {FORMAS_PAGAMENTO.map((forma) => {
                  const chave = forma.valor === 'DINHEIRO' ? 'dinheiro' : forma.valor === 'PIX' ? 'pix' : forma.valor === 'CARTAO_DEBITO' ? 'cartaoDebito' : 'cartaoCredito';
                  const valor = sessao.esperado[chave as keyof typeof sessao.esperado] as number;
                  const parte = sessao.esperado.totalVendas > 0 ? Math.round((valor / sessao.esperado.totalVendas) * 100) : 0;
                  const Icone = forma.valor === 'PIX' ? IconPix : forma.valor === 'DINHEIRO' ? IconDinheiro : IconCartao;
                  return (
                    <li key={forma.valor} className="flex items-center gap-3 px-4 py-3">
                      <Icone className="h-5 w-5 shrink-0 text-ink-muted" />
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="text-sm font-semibold text-ink">{forma.label}</span>
                          <span className="font-semibold tabular-nums">{formatCurrency(valor)}</span>
                        </div>
                        <span className="caixa-barra" aria-hidden><span style={{ width: `${parte}%` }} /></span>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>

            <div className="space-y-5">
            <div className="space-y-2">
              <h3 className="caixa-rotulo">Gaveta</h3>
              <div className="caixa-lista px-4 py-2">
                <LinhaResumo rotulo="Troco inicial" valor={sessao.gaveta.trocoInicial} />
                <LinhaResumo rotulo="Recebimentos em dinheiro" valor={sessao.gaveta.entradasDinheiro} />
                <LinhaResumo rotulo="Suprimentos" valor={sessao.gaveta.suprimentos} />
                <LinhaResumo rotulo="Sangrias" valor={0 - sessao.gaveta.sangrias} />
                <div className="mt-1 border-t border-line pt-2">
                  <LinhaResumo rotulo="Dinheiro esperado na gaveta" valor={sessao.gaveta.esperadoDinheiro} destaque />
                </div>
              </div>
            </div>

            {sessao.movimentos.length > 0 && (
              <div className="space-y-2">
                <h3 className="caixa-rotulo">Movimentos</h3>
                <div className="caixa-lista space-y-2 px-4 py-3">
                  {sessao.movimentos.filter((mov) => !mov.correcaoDeId).map((mov) => (
                    <div key={mov.id} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 text-sm">
                      <span>
                        {mov.tipo === 'SANGRIA' ? 'Sangria' : 'Suprimento'}
                        {mov.corrigidoEm && <span className="ml-2 text-xs font-semibold text-orange-dark">CORRIGIDA</span>}
                        {mov.observacao ? ` — ${mov.observacao}` : ''}
                      </span>
                      <span className={`font-semibold tabular-nums ${mov.tipo === 'SANGRIA' ? 'text-danger' : 'text-success'}`}>
                        {mov.tipo === 'SANGRIA' ? '-' : '+'}
                        {formatCurrency(sessao.movimentos.find((item) => item.correcaoDeId === mov.id && item.naturezaCorrecao === 'SUBSTITUICAO')?.valor ?? mov.valor)}
                      </span>
                      {!mov.corrigidoEm && (
                        <button type="button" className="min-h-9 text-xs font-semibold text-brand-600 underline" onClick={() => {
                          setMovimentoParaCorrigir(mov);
                          setValorCorrigido(formatCurrencyInputFromNumber(mov.valor));
                          setMotivoCorrecao(''); setAutorizadorEmail(''); setAutorizadorSenha(''); setErro(''); setDialogo('correcao');
                        }}>Corrigir</button>
                      )}
                      {mov.corrigidoEm && (
                        <button type="button" className="min-h-9 text-xs font-semibold text-brand-600 underline" onClick={() => setHistoricoAberto(historicoAberto === mov.id ? null : mov.id)}>Ver histórico</button>
                      )}
                      {historicoAberto === mov.id && <div className="w-full rounded-xl bg-surface-lighter p-2.5 text-xs text-ink-muted">
                        <div>Original: {formatCurrency(mov.valor)}</div>
                        <div>Estorno: {formatCurrency(sessao.movimentos.find((item) => item.correcaoDeId === mov.id && item.naturezaCorrecao === 'ESTORNO')?.valor ?? 0)}</div>
                        <div>Novo valor: {formatCurrency(sessao.movimentos.find((item) => item.correcaoDeId === mov.id && item.naturezaCorrecao === 'SUBSTITUICAO')?.valor ?? mov.valor)}</div>
                        <div>Motivo: {mov.motivoCorrecao}</div>
                        <div>Autorizado por: {mov.autorizadoPorId}</div>
                      </div>}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {canPermission('cash.movement.write') && <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                className="touch-btn-secondary"
                onClick={() => {
                  setTipoMovimento('SANGRIA');
                  setErro('');
                  setDialogo('movimento');
                }}
              >
                Sangria
              </button>
              <button
                type="button"
                className="touch-btn-secondary"
                onClick={() => {
                  setTipoMovimento('SUPRIMENTO');
                  setErro('');
                  setDialogo('movimento');
                }}
              >
                Suprimento
              </button>
            </div>}

            {erro && !dialogo && <div className="alert-error">{erro}</div>}
            {motivoBloqueioFechamento && canPermission('cash.close') && (
              <p className="rounded-2xl bg-orange-soft px-4 py-3 text-sm font-medium text-orange-dark">{motivoBloqueioFechamento}</p>
            )}

            {canPermission('cash.close') && canPermission('cash.values.read') && <button
              type="button"
              className="touch-btn-soft w-full disabled:opacity-50"
              disabled={bloqueioFechamento}
              onClick={abrirDialogoFechar}
              data-audit="operacao-caixa-fechar"
            >
              Fechar caixa
            </button>}
            {isDono && <button
              type="button"
              className="caixa-acao-texto w-full disabled:opacity-50"
              disabled={pedidosCozinhaPendentes > 0}
              title={pedidosCozinhaPendentes > 0 ? 'Finalize a cozinha antes do encerramento administrativo' : undefined}
              onClick={() => { setMotivoEncerramentoAdministrativo(''); setErro(''); setDialogo('encerrar-admin'); }}
              data-audit="operacao-caixa-encerrar-administrativamente"
            >
              Encerrar administrativamente
            </button>}
            </div>
            </div>
          </section>

          {(agendaCanonica ? contexto.tapsEnabled : sessao.trailerId) && <OperacaoTurnoTapsPanel pontoVendaId={pontoVendaId} />}
          {usaCardapio && (
            <div className="card space-y-3">
              <OperacaoTurnoCardapioPanel pontoVendaId={pontoVendaId} embedded />
            </div>
          )}
        </>
      )}

      {sessao?.status === 'FECHADO' && exibeValoresCaixa && (
        <div className="card space-y-3">
          <div>
            <h2 className="text-base font-semibold">Turno encerrado</h2>
            {sessao.fechadoEm && (
              <p className="mt-1 text-sm text-ink-muted">
                Encerrado em {formatDateTimeSaoPaulo(sessao.fechadoEm)}
                {sessao.abertoEm ? ` · aberto em ${formatDateTimeSaoPaulo(sessao.abertoEm)}` : ''}
              </p>
            )}
            {sessao.tipoEncerramento === 'ADMINISTRATIVO' ? (
              <p className="text-sm font-semibold text-orange-dark">Encerramento administrativo · conferência financeira pendente; contagens desconhecidas.</p>
            ) : sessao.tipoEncerramento === 'FINANCEIRO' ? (
              <p className="text-sm text-ink-faint">Fechamento financeiro conferido. Abra um novo turno abaixo quando for operar de novo.</p>
            ) : (
              <p className="text-sm text-ink-faint">Encerramento histórico sem classificação financeira.</p>
            )}
          </div>
          {!compacto && sessao.tipoEncerramento !== 'ADMINISTRATIVO' && (
            <div className="space-y-2">
              <h3 className="font-semibold">Conferência</h3>
              {FORMAS_PAGAMENTO.map((forma) => {
                const esperadoChave =
                  forma.valor === 'DINHEIRO'
                    ? 'dinheiro'
                    : forma.valor === 'PIX'
                      ? 'pix'
                      : forma.valor === 'CARTAO_DEBITO'
                        ? 'cartaoDebito'
                        : 'cartaoCredito';
                const contadoChave =
                  forma.valor === 'DINHEIRO'
                    ? 'dinheiro'
                    : forma.valor === 'PIX'
                      ? 'pix'
                      : forma.valor === 'CARTAO_DEBITO'
                        ? 'cartaoDebito'
                        : 'cartaoCredito';
                const esperado =
                  forma.valor === 'DINHEIRO'
                    ? sessao.gaveta.esperadoDinheiro
                    : (sessao.esperado[esperadoChave as keyof typeof sessao.esperado] as number);
                const contadoValor = sessao.contado?.[contadoChave as keyof NonNullable<typeof sessao.contado>] ?? 0;
                const diff = sessao.diferencas?.[contadoChave as keyof NonNullable<typeof sessao.diferencas>] ?? 0;

                return (
                  <div key={forma.valor} className="flex items-baseline justify-between gap-2 text-sm">
                    <span>{forma.label}</span>
                    <div className="text-right">
                      <div>
                        {formatCurrency(contadoValor)}{' '}
                        <span className="text-ink-faint">/ {formatCurrency(esperado)}</span>
                      </div>
                      <Diferenca valor={diff} />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
          {sessao.observacaoFechamento && (
            <p className="text-sm text-ink-faint">Obs.: {sessao.observacaoFechamento}</p>
          )}
        </div>
      )}

      <Modal
        open={dialogo === 'abrir' && Boolean(aberturaPendente)}
        onClose={() => {
          if (abrir.isPending) return;
          setAberturaPendente(null);
          setDialogo('nenhum');
        }}
        closeOnBackdrop={!abrir.isPending}
        title="Confirmar abertura do caixa"
        aviso="info"
      >
        <div className="space-y-4 py-2" data-testid="confirmar-abertura-caixa">
          {erro && <div role="alert" className="alert-error">{erro}</div>}
          <dl className="divide-y divide-line rounded-2xl border border-line px-4 text-left">
            <div className="flex items-baseline justify-between gap-4 py-3">
              <dt className="shrink-0 text-sm text-ink-muted">Agendamento</dt>
              <dd className="text-right font-semibold text-ink">
                {aberturaPendente?.ocorrenciaId
                  ? (() => {
                      const item = ocorrenciasElegiveis.find((ocorrencia) => ocorrencia.id === aberturaPendente.ocorrenciaId);
                      return item ? `${item.nome} · ${dataCalendarioPt(item.data)} · ${item.horaInicio ?? 'horário a confirmar'}${item.horaFim ? `–${item.horaFim}` : ''}` : 'Agendamento indisponível';
                    })()
                  : 'Sem agendamento'}
              </dd>
            </div>
            <div className="flex items-baseline justify-between gap-4 py-3">
              <dt className="shrink-0 text-sm text-ink-muted">Troco inicial</dt>
              <dd className="text-right font-semibold text-ink">{formatCurrency(aberturaPendente?.trocoInicial ?? 0)}</dd>
            </div>
            <div className="flex items-baseline justify-between gap-4 py-3">
              <dt className="shrink-0 text-sm text-ink-muted">Cardápio</dt>
              <dd className="text-right font-semibold text-ink">{aberturaPendente?.cardapioResumo}</dd>
            </div>
          </dl>
          {agendaCanonica && !aberturaPendente?.ocorrenciaId && ocorrenciasElegiveis.length > 0 && (
            <p className="rounded-lg border border-line bg-surface-lighter/50 p-3 text-sm text-ink-muted">Você escolheu abrir sem agendamento.</p>
          )}
          <p className="text-sm leading-relaxed text-ink-muted">As novas comandas deste turno ficarão vinculadas ao agendamento confirmado.</p>
          {agendaCanonica && (ocorrenciasQuery.isError || ocorrenciasQuery.isFetching) && (
            <div role={ocorrenciasQuery.isError ? 'alert' : 'status'} className="flex flex-wrap items-center justify-between gap-2 text-sm text-danger">
              <span>{ocorrenciasQuery.isError ? 'A consulta de agendamentos falhou. Confirme novamente após recuperar a lista.' : 'Atualizando agendamentos…'}</span>
              {ocorrenciasQuery.isError && <button type="button" className="touch-btn-secondary touch-btn-sm" onClick={() => void ocorrenciasQuery.refetch()}>Tentar novamente</button>}
            </div>
          )}
          <div className="grid gap-2 pt-2 sm:grid-cols-2">
            <button type="button" className="touch-btn-orange min-h-12 w-full" disabled={abrir.isPending} onClick={() => { setAberturaPendente(null); setDialogo('nenhum'); }}>Voltar</button>
            <button type="button" className="touch-btn-primary min-h-12 w-full" disabled={abrir.isPending || !aberturaConfirmacaoValida} data-audit="operacao-caixa-abrir-confirmar" onClick={() => abrir.mutate()}>
              {abrir.isPending ? 'Abrindo caixa…' : 'Confirmar e abrir caixa'}
            </button>
          </div>
        </div>
      </Modal>

      {usaCardapio && (
        <Modal
          open={dialogo === 'cardapio'}
          onClose={() => setDialogo('nenhum')}
          title="Cardápio do turno"
          hideHeaderClose
        >
          <OperacaoTurnoCardapioPanel
            pontoVendaId={pontoVendaId}
            embedded
            onClose={() => setDialogo('nenhum')}
          />
        </Modal>
      )}

      <Modal
        open={dialogo === 'movimento'}
        onClose={() => setDialogo('nenhum')}
        title={tipoMovimento === 'SANGRIA' ? 'Registrar sangria' : 'Registrar suprimento'}
      >
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!valorMovimento.trim() || parseCurrencyInput(valorMovimento) <= 0) {
              return setErro('Informe um valor válido');
            }
            movimento.mutate();
          }}
        >
          <p className="text-sm text-ink-muted">{tipoMovimento === 'SANGRIA' ? 'Dinheiro que sai da gaveta durante o turno.' : 'Dinheiro que entra na gaveta durante o turno.'}</p>
          <div className="space-y-1.5">
            <label className="label" htmlFor="valor-movimento">Valor</label>
            <CurrencyInput id="valor-movimento" autoFocus className="input text-base font-semibold" value={valorMovimento} onChange={(valor) => { setValorMovimento(valor); if (erro) setErro(''); }} aria-invalid={Boolean(erro) || undefined} aria-describedby={erro ? 'erro-movimento' : undefined} />
            {erro && <p id="erro-movimento" role="alert" className="text-sm font-semibold text-danger">{erro}</p>}
          </div>
          <div className="space-y-1.5">
            <label className="label" htmlFor="obs-movimento">Observação (opcional)</label>
            <input id="obs-movimento" className="input" placeholder={tipoMovimento === 'SANGRIA' ? 'Ex.: depósito no cofre' : 'Ex.: troco trazido do cofre'} value={obsMovimento} onChange={(e) => setObsMovimento(e.target.value)} />
          </div>
          <button type="submit" className="touch-btn-primary w-full" disabled={movimento.isPending} data-audit={tipoMovimento === 'SANGRIA' ? 'operacao-caixa-sangria' : 'operacao-caixa-suprimento'}>
            {movimento.isPending ? 'Salvando...' : 'Confirmar'}
          </button>
        </form>
      </Modal>

      <Modal open={dialogo === 'correcao'} onClose={() => !corrigir.isPending && setDialogo('nenhum')} title="Corrigir movimentação">
        <form className="space-y-4" onSubmit={(e) => {
          e.preventDefault();
          if (!valorCorrigido.trim() || parseCurrencyInput(valorCorrigido) <= 0) return setErro('Informe o novo valor');
          if (!motivoCorrecao.trim()) return setErro('Informe o motivo da correção');
          corrigir.mutate();
        }}>
          {erro && <div className="alert-error">{erro}</div>}
          <p className="text-sm text-ink-faint">Valor atual: {movimentoParaCorrigir && formatCurrency(movimentoParaCorrigir.valor)}</p>
          <div><label className="label">Novo valor (R$)</label><CurrencyInput autoFocus value={valorCorrigido} onChange={setValorCorrigido} /></div>
          <div><label className="label">Motivo</label><input className="input" value={motivoCorrecao} onChange={(e) => setMotivoCorrecao(e.target.value)} maxLength={500} /></div>
          <fieldset className="space-y-3 border-t border-ink/10 pt-3"><legend className="text-sm font-semibold">Autorização do responsável</legend>
            <div><label className="label">E-mail do DONO</label><input className="input" type="email" autoComplete="username" value={autorizadorEmail} onChange={(e) => setAutorizadorEmail(e.target.value)} /></div>
            <div><label className="label">Senha</label><input className="input" type="password" autoComplete="current-password" value={autorizadorSenha} onChange={(e) => setAutorizadorSenha(e.target.value)} /></div>
          </fieldset>
          <button type="submit" className="touch-btn-primary w-full" disabled={corrigir.isPending} data-audit="operacao-caixa-corrigir">{corrigir.isPending ? 'Corrigindo...' : 'Autorizar e corrigir'}</button>
        </form>
      </Modal>

      <Modal
        open={dialogo === 'encerrar-admin' && Boolean(sessao?.status === 'ABERTO' && isDono)}
        onClose={() => !encerrarAdministrativamente.isPending && setDialogo('nenhum')}
        title="Encerramento administrativo"
      >
        <form className="space-y-4" onSubmit={(event) => {
          event.preventDefault();
          if (motivoEncerramentoAdministrativo.trim().length < 8) {
            setErro('Informe o motivo com pelo menos 8 caracteres');
            return;
          }
          encerrarAdministrativamente.mutate();
        }}>
          <p className="text-sm text-ink-muted">Retira a sessão do conjunto operacional aberto. Não informa contagens, não altera pagamentos e deixa a conferência financeira pendente.</p>
          {erro && <div className="alert-error">{erro}</div>}
          <div>
            <label className="label" htmlFor="motivo-encerramento-administrativo">Motivo</label>
            <textarea id="motivo-encerramento-administrativo" className="input min-h-28" value={motivoEncerramentoAdministrativo} onChange={(event) => setMotivoEncerramentoAdministrativo(event.target.value)} minLength={8} maxLength={500} required />
          </div>
          <button type="submit" className="touch-btn-primary w-full" disabled={encerrarAdministrativamente.isPending}>
            {encerrarAdministrativamente.isPending ? 'Encerrando...' : 'Confirmar encerramento administrativo'}
          </button>
        </form>
      </Modal>

      <Modal
        open={dialogo === 'fechar' && exibeValoresCaixa && canPermission('cash.close') && canPermission('cash.values.read')}
        hideHeader
        onClose={() => {
          if (fechar.isPending) return;
          setDialogo('nenhum');
          setErro('');
        }}
        title="Fechar caixa"
        hideHeaderClose
        footer={
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 sm:gap-3">
            <button
              type="button"
              className="touch-btn-orange w-full min-h-12"
              disabled={fechar.isPending}
              onClick={() => {
                setDialogo('nenhum');
                setErro('');
              }}
            >
              Cancelar
            </button>
            <button
              type="submit"
              form="fechar-caixa-form"
              className="touch-btn-primary w-full min-h-12"
              disabled={fechar.isPending}
              data-audit="operacao-caixa-fechar-confirmar"
            >
              {fechar.isPending ? 'Fechando...' : 'Confirmar fechamento'}
            </button>
          </div>
        }
      >
        <form
          id="fechar-caixa-form"
          className="space-y-5 pb-2 pt-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (contagensFaltando.length > 0) {
              setCobrarContagem(true);
              e.currentTarget.querySelector<HTMLInputElement>(`[data-contagem="${contagensFaltando[0]}"]`)?.focus();
              return;
            }
            fechar.mutate();
          }}
        >
          <header>
            <h2 id="modal-title" className="text-2xl font-bold">Fechar caixa</h2>
            <p className="mt-1 text-sm leading-relaxed text-ink-muted">Conte o que há fisicamente e ajuste se necessário. A diferença aparece no resumo.</p>
          </header>
          <div className="flex items-center justify-between gap-4 rounded-2xl bg-surface-lighter px-4 py-3">
            <span className="text-sm font-semibold text-ink-soft">Diferença</span>
            <strong className={`text-xl font-bold tabular-nums ${!diferencaFechamento ? 'text-ink' : diferencaFechamento > 0 ? 'text-success' : 'text-danger'}`}>{diferencaFechamento === undefined ? '—' : formatCurrency(diferencaFechamento)}</strong>
          </div>
          {erro && <div className="alert-error">{erro}</div>}
          <div className="grid gap-3 sm:grid-cols-2">
            {FORMAS_PAGAMENTO.map((forma) => {
              const chave = forma.valor === 'DINHEIRO' ? 'dinheiro' : forma.valor === 'PIX' ? 'pix' : forma.valor === 'CARTAO_DEBITO' ? 'debito' : 'credito';
              const esperado = !exibeValoresCaixa ? undefined : forma.valor === 'DINHEIRO'
                ? sessao?.gaveta.esperadoDinheiro
                : forma.valor === 'PIX'
                  ? sessao?.esperado.pix
                  : forma.valor === 'CARTAO_DEBITO'
                    ? sessao?.esperado.cartaoDebito
                    : sessao?.esperado.cartaoCredito;
              if (esperado === undefined) return null;
              const valorConferido = parseCurrencyInput(contado[chave] ?? '');
              const diferenca = valorConferido - esperado;
              const falta = cobrarContagem && contagensFaltando.includes(chave);
              const rotulo = forma.valor === 'DINHEIRO' ? 'Contado' : 'Conferido';
              const rotuloEsperado = forma.valor === 'DINHEIRO' ? 'Esperado na gaveta' : 'Esperado neste caixa';
              return (
                <div key={forma.valor} className="caixa-contagem">
                  <div className="flex items-center gap-2">
                    <span className="text-ink-muted"><IconeFechamento tipo={forma.valor} /></span>
                    <label htmlFor={`contagem-${chave}`} className="font-semibold text-ink">{rotulo} — {forma.label}</label>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-x-3 text-sm">
                    <span className="text-ink-muted">{rotuloEsperado}: <strong className="text-ink">{formatCurrency(esperado)}</strong></span>
                    <span className={diferenca === 0 ? 'text-ink-muted' : diferenca > 0 ? 'font-semibold text-success' : 'font-semibold text-danger'}>
                      Diferença: {diferenca > 0 ? '+' : ''}{formatCurrency(diferenca)}
                    </span>
                  </div>
                  <CurrencyInput id={`contagem-${chave}`} data-contagem={chave} aria-invalid={falta || undefined} aria-label={`${rotulo} — ${forma.label}`} className="input text-base font-semibold" value={contado[chave] ?? ''} onChange={(valor) => setContado((atual) => ({ ...atual, [chave]: valor }))} />
                  {falta && <p role="alert" className="text-sm font-semibold text-danger">Falta preencher. Se não há nada, digite 0.</p>}
                </div>
              );
            })}
            <div className="sm:col-span-2 flex items-center justify-between gap-4 rounded-2xl bg-orange-soft px-4 py-3">
              <div>
                <p className="font-semibold text-ink">Pendente do turno</p>
                <p className="mt-0.5 text-sm text-ink-muted">Contas ainda não recebidas; não entram na conferência dos valores pagos.</p>
              </div>
              <strong className="shrink-0 text-lg font-bold tabular-nums text-orange-dark">{formatCurrency(sessao?.pendente ?? 0)}</strong>
            </div>
            <div className="sm:col-span-2 space-y-2">
              <div>
                <p className="font-semibold text-ink">Data e hora do encerramento</p>
                <p className="mt-0.5 text-sm text-ink-muted">Use o horário em que a operação realmente acabou (ex.: após a última venda), mesmo que você só consiga fechar o caixa no dia seguinte. Deve ser depois da última comanda do turno.</p>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="label" htmlFor="fechado-em-data">Data</label>
                  <input
                    id="fechado-em-data"
                    type="date"
                    className="input"
                    value={fechadoEmData}
                    max={toDatetimeLocalSaoPaulo().slice(0, 10)}
                    onChange={(e) => setFechadoEmData(e.target.value)}
                    required
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="label" htmlFor="fechado-em-hora">Hora</label>
                  <input
                    id="fechado-em-hora"
                    type="time"
                    className="input"
                    value={fechadoEmHora}
                    onChange={(e) => setFechadoEmHora(e.target.value)}
                    required
                  />
                </div>
              </div>
            </div>
            <div className="sm:col-span-2 space-y-1.5"><label className="label" htmlFor="obs-fechamento">Observação (opcional)</label><input id="obs-fechamento" className="input" value={obsFechamento} onChange={(e) => setObsFechamento(e.target.value)} placeholder="Adicione uma observação, se necessário..." /></div>
          </div>
        </form>
      </Modal>
    </>
  );
}
