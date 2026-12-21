import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useBlocker } from 'react-router-dom';
import { api, ApiError } from '../../lib/api';
import { Modal } from '../Modal';
import { PageHeader } from '../PageHeader';

type Agenda = { id: string; nome: string; diaSemana: number; primeiraData?: string | null; geracaoDesde?: string | null; ultimaData?: string | null; horaInicio: string; horaFim: string | null; local: string | null; ativa: boolean; archivedAt?: string | null; _count: { ocorrencias: number } };
type Confirmation = { kind: 'discard'; navigation?: boolean; restoring?: boolean } | { kind: 'cancel'; item: Ocorrencia } | { kind: 'restore'; item: Ocorrencia; requestId: string } | { kind: 'stop'; agendaId: string } | { kind: 'resume'; agendaId: string; requestId: string; aPartirDe: string } | { kind: 'archive'; agendaId: string };
type Ocorrencia = { id: string; agendaId: string | null; agenda?: { archivedAt?: string | null } | null; nome: string; data: string; horaInicio?: string | null; horaFim?: string | null; local?: string | null; status: 'PROGRAMADA' | 'ABERTA' | 'FECHADA' | 'CANCELADA'; podeEditar: boolean; podeCancelar: boolean; podeRestaurar?: boolean; bloqueio: string | null; bloqueioRestauracao?: string | null };
type Draft = { requestId: string; nome: string; data: string; diaSemana: number; horaInicio: string; horaFim: string; local: string; repetirSemanalmente: boolean; agendaId?: string; ocorrenciaId?: string; fim: string; semFim: boolean; gerarDatas: boolean; geracaoDesde?: string | null; activationFrom?: string; activationRequested?: boolean };
type RestoreDraft = { item: Ocorrencia; requestId: string; data: string; horaInicio: string; horaFim: string };
const dias = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];
const estados = { PROGRAMADA: 'Programada', ABERTA: 'Aberta', FECHADA: 'Fechada', CANCELADA: 'Cancelada' };
const corDoSelo = { PROGRAMADA: 'bg-brand-50 text-brand-700', ABERTA: 'bg-success-soft text-success', FECHADA: 'bg-surface-lighter text-ink-muted', CANCELADA: 'bg-danger-soft text-danger' };
const DESENHOS = {
  anterior: 'm15 6-6 6 6 6',
  proximo: 'm9 6 6 6-6 6',
  repetir: 'M17 2.5 20.5 6 17 9.5M3.5 11V9a3 3 0 0 1 3-3h14M7 21.5 3.5 18 7 14.5M20.5 13v2a3 3 0 0 1-3 3h-14',
  data: 'M6.5 5h11a3 3 0 0 1 3 3v9.5a3 3 0 0 1-3 3h-11a3 3 0 0 1-3-3V8a3 3 0 0 1 3-3ZM3.5 10h17M8 3v4M16 3v4',
  hora: 'M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17ZM12 7.5V12l3 2',
  local: 'M12 21s7-6.2 7-11a7 7 0 1 0-14 0c0 4.8 7 11 7 11ZM12 7.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5Z',
  travado: 'M7.5 11h9A2.5 2.5 0 0 1 19 13.5V18a2.5 2.5 0 0 1-2.5 2.5h-9A2.5 2.5 0 0 1 5 18v-4.5A2.5 2.5 0 0 1 7.5 11ZM8 11V8a4 4 0 0 1 8 0v3',
};
function Icone({ nome, className = 'h-5 w-5 shrink-0' }: { nome: keyof typeof DESENHOS; className?: string }) {
  return <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={DESENHOS[nome]} /></svg>;
}
function Selo({ status }: { status: Ocorrencia['status'] }) { return <span className={`catalogo-selo ${corDoSelo[status]}`}>{estados[status]}</span>; }
function dataBr(key: string) { return key.slice(0, 10).split('-').reverse().join('/'); }
function dateKey(date: Date) { return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`; }
function localDate(key: string) { return new Date(`${key}T12:00:00`); }
function labelDate(key: string) { return localDate(key).toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' }); }
function monthRange(key: string) { const date = localDate(key); return { inicio: dateKey(new Date(date.getFullYear(), date.getMonth(), 1)), fim: dateKey(new Date(date.getFullYear(), date.getMonth() + 1, 0)) }; }

export function AgendaOperacionalPanel() {
  const today = dateKey(new Date());
  const [selected, setSelected] = useState(today);
  const [month, setMonth] = useState(today);
  const [view, setView] = useState<'Mês' | 'Lista'>('Mês');
  const [rulesOpen, setRulesOpen] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const [showArchivedOccurrenceHistory, setShowArchivedOccurrenceHistory] = useState(false);
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const [notice, setNotice] = useState('');
  const [detail, setDetail] = useState<Ocorrencia | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [restoreDraft, setRestoreDraft] = useState<RestoreDraft | null>(null);
  const [baseline, setBaseline] = useState('');
  const [error, setError] = useState('');
  const submitLock = useRef(false);
  const resumeFocusIndex = useRef<number | null>(null);
  const navigationPrompted = useRef(false);
  const queryClient = useQueryClient();
  const { inicio, fim } = monthRange(month);
  useEffect(() => { setShowArchivedOccurrenceHistory(false); }, [month]);
  const query = useQuery({ queryKey: ['operacao-agenda-ocorrencias', 'gestao', inicio, fim], queryFn: () => api.get<{ agendas: Agenda[]; ocorrencias: Ocorrencia[] }>(`/api/operacao/agenda/ocorrencias?inicio=${inicio}&fim=${fim}`) });
  const agendas = query.data?.agendas ?? [];
  const archivedQuery = useQuery({ queryKey: ['operacao-agenda-arquivadas'], queryFn: () => api.get<{ agendas: Agenda[] }>('/api/operacao/agenda/agendas/arquivadas'), enabled: rulesOpen && showArchived });
  const displayedRules = showArchived ? archivedQuery.data?.agendas ?? [] : agendas;
  const ocorrencias = query.data?.ocorrencias ?? [];
  const hiddenHistoryCount = ocorrencias.filter((item) => item.status === 'CANCELADA' || Boolean(item.agenda?.archivedAt)).length;
  const displayedOccurrences = showArchivedOccurrenceHistory ? ocorrencias : ocorrencias.filter((item) => item.status !== 'CANCELADA' && !item.agenda?.archivedAt);
  const byDay = useMemo(() => {
    const result = new Map<string, Ocorrencia[]>();
    for (const item of displayedOccurrences) result.set(item.data, [...(result.get(item.data) ?? []), item]);
    return result;
  }, [displayedOccurrences]);
  const visibleDays = view === 'Mês' ? [[selected, byDay.get(selected) ?? []] as const] : [...byDay.entries()].sort(([a], [b]) => a.localeCompare(b));
  const mutation = useMutation({
    mutationFn: (operation: { path: string; body: unknown; method?: 'POST' | 'PATCH'; restoreItem?: Ocorrencia }) => operation.method === 'PATCH' ? api.patch(operation.path, operation.body) : api.post(operation.path, operation.body),
    onSuccess: (result, operation) => {
      const saved = operation.body as Partial<Draft>;
      if (operation.restoreItem) {
        const item = operation.restoreItem;
        const updated = { ...item, data: String(saved.data), horaInicio: String(saved.horaInicio), horaFim: String(saved.horaFim), status: 'PROGRAMADA' as const, podeEditar: true, podeCancelar: true, podeRestaurar: false, bloqueio: null, bloqueioRestauracao: null };
        setDetail(updated); setMonth(updated.data); setSelected(updated.data); setRestoreDraft(null); setNotice('Agendamento restaurado.');
      } else {
        if (saved.requestId && saved.data) { setMonth(saved.data); setSelected(saved.data); }
        const response = result as { nome?: string; criadas?: number; datasCriadas?: string[]; motivo?: string; reativada?: boolean; foraDoPeriodo?: Array<{ data: string; status: string; possuiHistorico: boolean }> };
        const ruleName = response.nome || (operation.body as { nome?: string }).nome || 'Repetição';
        if (operation.path.endsWith('/arquivar')) setNotice(`${ruleName}: removida da lista. As datas existentes foram preservadas.`);
        else if (operation.path.endsWith('/interromper')) setNotice(`${ruleName} pausada. As datas existentes foram preservadas.`);
        else if (operation.path.endsWith('/salvar-e-ativar')) {
          const dates = response.datasCriadas ?? []; const created = response.criadas ?? 0;
          if (created && dates.length) setNotice(`${ruleName} ativada: ${created} novas datas criadas, de ${dataBr(dates[0]!)} até ${dataBr(dates.at(-1)!)}.`);
          else { const why = response.motivo === 'PERIODO_ENCERRADO' ? 'o período de geração já terminou' : response.motivo === 'SEM_DATA_NO_DIA_DA_REPETICAO' ? 'não há datas do dia da semana nesta janela' : response.motivo === 'DATAS_JA_EXISTIAM' ? 'as datas correspondentes já existem' : 'não havia novas datas elegíveis na janela de 90 dias'; setNotice(`${ruleName}: nenhuma nova data criada porque ${why}.`); }
          const outside = response.foraDoPeriodo ?? []; if (outside.length) setNotice((current) => `${current} ${outside.length} ocorrência(s) futura(s) fora do término foram preservadas; trate-as em ação explícita.`);
        }
        else if (operation.method === 'PATCH') { const outside = response.foraDoPeriodo ?? []; const paused = (result as { ativa?: boolean }).ativa === false; setNotice(`${ruleName}: alterações salvas.${paused ? ' A repetição continua pausada.' : ' A repetição continua ativa; as mudanças valem para novas ocorrências.'}` + (outside.length ? ` ${outside.length} ocorrência(s) futura(s) fora do período foram preservadas para tratamento explícito.` : '')); }
        else if (operation.path.endsWith('/cancelar')) setNotice('Agendamento cancelado.');
        else {
          const created = response.criadas ?? 0;
          const reason = response.motivo === 'DEFINICAO_SALVA_SEM_AGENDAR' ? ' Definição salva sem agendar novas datas.' : response.motivo === 'SEM_DATA_NO_DIA_DA_REPETICAO' ? ' Não havia datas do dia da semana dentro do período.' : response.motivo === 'DATAS_JA_EXISTIAM' ? ' As datas correspondentes já existiam.' : '';
          const outside = response.foraDoPeriodo ?? [];
          const outsideText = outside.length ? ' ' + outside.length + ' ocorrência(s) futura(s) fora do período foram mantidas: ' + outside.map((item) => dataBr(item.data) + ' (' + (estados[item.status as keyof typeof estados] ?? item.status) + (item.possuiHistorico ? ', com histórico' : '') + ')').join(', ') + '. Trate-as em ação explícita separada.' : '';
          setNotice((response.reativada ? 'Repetição retomada.' : 'Regra salva.') + ' ' + created + ' nova(s) data(s) criada(s).' + reason + outsideText);
        }
        setDraft(null); setDetail(null);
      }
      setError(''); void queryClient.invalidateQueries({ queryKey: ['operacao-agenda-ocorrencias'] }); void queryClient.invalidateQueries({ queryKey: ['operacao-agenda-arquivadas'] });
    },
    onError: (err, operation) => {
      if (operation.restoreItem) { const body = operation.body as RestoreDraft; setRestoreDraft({ item: operation.restoreItem, requestId: body.requestId, data: body.data, horaInicio: body.horaInicio ?? '', horaFim: body.horaFim ?? '' }); setDetail(null); }
      if (err instanceof ApiError && err.body?.code === 'AGENDA_HORARIO_CONFLITO' && err.body.details && typeof err.body.details === 'object') {
        const conflict = (err.body.details as { conflito?: { nome?: string; data?: string; horaInicio?: string | null; horaFim?: string | null } }).conflito;
        if (conflict?.nome && conflict.data && conflict.horaInicio && conflict.horaFim) {
          setError(`Conflito com ${conflict.nome} em ${dataBr(conflict.data)}, das ${conflict.horaInicio.slice(0, 5)} às ${conflict.horaFim.slice(0, 5)}.`);
          return;
        }
      }
      setError(err instanceof ApiError ? err.message : 'Não foi possível salvar. Tente novamente.');
    },
    onSettled: () => { submitLock.current = false; },
  });
  function write(path: string, body: unknown, restoreItem?: Ocorrencia, method?: 'POST' | 'PATCH') { if (submitLock.current) return; submitLock.current = true; setError(''); setNotice(''); mutation.mutate({ path, body, restoreItem, method }); }
  function ask(value: Confirmation) { setNotice(''); const nodes = [...document.querySelectorAll<HTMLElement>('[role="dialog"] button:not(:disabled), [role="dialog"] input:not(:disabled), [role="dialog"] select:not(:disabled), [role="dialog"] summary')]; resumeFocusIndex.current = nodes.indexOf(document.activeElement as HTMLElement); setConfirmation(value); }
  function closeDraft() { if (mutation.isPending) return; if (draft && JSON.stringify(draft) !== baseline) { ask({ kind: 'discard' }); return; } setDraft(null); setError(''); }
  function refuseConfirmation() { if (confirmation?.kind === 'discard' && confirmation.navigation && blocker.state === 'blocked') blocker.reset(); setConfirmation(null); }
  function acceptConfirmation() {
    if (!confirmation || mutation.isPending) return;
    const selectedConfirmation = confirmation; setConfirmation(null);
    if (selectedConfirmation.kind === 'discard') { if (selectedConfirmation.restoring && restoreDraft) { setDetail(restoreDraft.item); setRestoreDraft(null); } else setDraft(null); setError(''); if (selectedConfirmation.navigation && blocker.state === 'blocked') blocker.proceed(); }
    else if (selectedConfirmation.kind === 'cancel') write(`/api/operacao/agenda/ocorrencias/${encodeURIComponent(selectedConfirmation.item.id)}/cancelar`, {});
    else if (selectedConfirmation.kind === 'restore') { const item = selectedConfirmation.item; const body = { requestId: selectedConfirmation.requestId!, data: item.data, horaInicio: item.horaInicio ?? null, horaFim: item.horaFim ?? null }; write(`/api/operacao/agenda/ocorrencias/${encodeURIComponent(item.id)}/restaurar`, body, item); }
    else if (selectedConfirmation.kind === 'resume') write(`/api/operacao/agenda/agendas/${encodeURIComponent(selectedConfirmation.agendaId)}/retomar`, { requestId: selectedConfirmation.requestId, ...(selectedConfirmation.aPartirDe ? { aPartirDe: selectedConfirmation.aPartirDe } : {}) });
    else write(`/api/operacao/agenda/agendas/${encodeURIComponent(selectedConfirmation.agendaId)}/${selectedConfirmation.kind === 'archive' ? 'arquivar' : 'interromper'}`, {});
  }
  function openDraft(values: Partial<Draft> = {}) {
    const next = { requestId: crypto.randomUUID(), nome: '', data: selected, diaSemana: localDate(selected).getDay(), horaInicio: '18:00', horaFim: '', local: '', repetirSemanalmente: false, fim: '', semFim: true, gerarDatas: true, ...values };
    setDetail(null); setRulesOpen(false); setError(''); setNotice(''); setDraft(next); setBaseline(JSON.stringify(next));
  }
  function openRule(agenda: Agenda, requestActivation = false) {
    const end = agenda.ultimaData?.slice(0, 10) ?? '';
    openDraft({ nome: agenda.nome, diaSemana: agenda.diaSemana, data: '', fim: end, semFim: !agenda.ultimaData, horaInicio: agenda.horaInicio, horaFim: agenda.horaFim ?? '', local: agenda.local ?? '', repetirSemanalmente: true, agendaId: agenda.id, gerarDatas: false, geracaoDesde: agenda.geracaoDesde, activationFrom: agenda.geracaoDesde?.slice(0, 10) ?? '', activationRequested: requestActivation });
  }
  function navigate(offset: number) {
    const date = localDate(month); const next = dateKey(new Date(date.getFullYear(), date.getMonth() + offset, 1));
    setMonth(next); setSelected(next);
  }
  function cancel(item: Ocorrencia) {
    ask({ kind: 'cancel', item });
  }
  function restore(item: Ocorrencia) { ask({ kind: 'restore', item, requestId: crypto.randomUUID() }); }
  function closeRestoreDraft() { if (mutation.isPending || !restoreDraft) return; if (restoreDraft.data !== restoreDraft.item.data || restoreDraft.horaInicio !== (restoreDraft.item.horaInicio ?? '') || restoreDraft.horaFim !== (restoreDraft.item.horaFim ?? '')) { ask({ kind: 'discard', restoring: true }); return; } setRestoreDraft(null); setError(''); setDetail(restoreDraft.item); }
  function stop(agendaId: string) {
    setNotice('');
    ask({ kind: 'stop', agendaId });
  }
  const rule = agendas.find((agenda) => agenda.id === draft?.agendaId);
  const originalDraft = useMemo(() => { try { return baseline ? JSON.parse(baseline) as Draft : null; } catch { return null; } }, [baseline]);
  const preserveIncompleteLegacyTime = Boolean(draft && originalDraft && (!originalDraft.horaInicio || !originalDraft.horaFim) && draft.horaInicio === originalDraft.horaInicio && draft.horaFim === originalDraft.horaFim && (draft.ocorrenciaId || draft.agendaId));
  const detailRule = agendas.find((agenda) => agenda.id === detail?.agendaId);
  const first = localDate(inicio); const length = localDate(fim).getDate();
  const cells = Array.from({ length: Math.ceil((first.getDay() + length) / 7) * 7 }, (_, index) => index - first.getDay() + 1);
  const modalOpen = Boolean(draft || detail || restoreDraft || rulesOpen || confirmation);
  const dirty = Boolean((draft && JSON.stringify(draft) !== baseline) || (restoreDraft && (restoreDraft.data !== restoreDraft.item.data || restoreDraft.horaInicio !== (restoreDraft.item.horaInicio ?? '') || restoreDraft.horaFim !== (restoreDraft.item.horaFim ?? ''))));
  const blocker = useBlocker(dirty);
  function saveDraft(activate = false) {
    if (!draft) return;
    if (draft.agendaId) {
      if (activate && !draft.geracaoDesde && !draft.activationFrom && !draft.activationRequested) { setDraft({ ...draft, activationRequested: true }); setError(''); return; }
      if (activate && !draft.geracaoDesde && !draft.activationFrom) { setError('Informe “Gerar próximas datas a partir de” para ativar.'); return; }
      const form = document.getElementById('agendamento-form') as HTMLFormElement | null;
      if (!form?.reportValidity()) return;
      const definition: Record<string, unknown> = { nome: draft.nome, diaSemana: draft.diaSemana, horaInicio: draft.horaInicio || undefined, horaFim: draft.horaFim || undefined, local: draft.local || null, ultimaData: draft.semFim ? null : draft.fim };
      if (preserveIncompleteLegacyTime) { delete definition.horaInicio; delete definition.horaFim; }
      if (activate) write(`/api/operacao/agenda/agendas/${encodeURIComponent(draft.agendaId)}/salvar-e-ativar`, { requestId: draft.requestId, ...definition, ...(draft.geracaoDesde ? {} : { aPartirDe: draft.activationFrom }) });
      else write(`/api/operacao/agenda/agendas/${encodeURIComponent(draft.agendaId)}`, definition, undefined, 'PATCH');
      return;
    }
    const body: Record<string, unknown> = { ...draft, diaSemana: draft.diaSemana, fim: draft.repetirSemanalmente ? (draft.semFim ? null : draft.fim) : undefined, horaFim: draft.horaFim || null, local: draft.local || null };
    delete body.semFim; delete body.gerarDatas; delete body.geracaoDesde; delete body.activationFrom; delete body.activationRequested;
    if (preserveIncompleteLegacyTime) { delete body.horaInicio; delete body.horaFim; }
    write('/api/operacao/agenda/agendamentos', body);
  }
  useEffect(() => {
    if (blocker.state !== 'blocked') { navigationPrompted.current = false; return; }
    if (mutation.isPending) { blocker.reset(); return; }
    if (!navigationPrompted.current) { navigationPrompted.current = true; ask({ kind: 'discard', navigation: true }); }
  }, [blocker, mutation.isPending]);
  useEffect(() => {
    if (!modalOpen) return;
    const previous = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow; document.body.style.overflow = 'hidden';
    const timer = window.setTimeout(() => { const nodes = [...document.querySelectorAll<HTMLElement>('[role="dialog"] button:not(:disabled), [role="dialog"] input:not(:disabled), [role="dialog"] select:not(:disabled), [role="dialog"] summary')]; const index = confirmation ? 0 : resumeFocusIndex.current; (index !== null && index >= 0 ? nodes[index] ?? nodes[0] : document.querySelector<HTMLElement>('[role="dialog"] input, [role="dialog"] button'))?.focus(); if (!confirmation) resumeFocusIndex.current = null; }, 0);
    return () => { clearTimeout(timer); document.body.style.overflow = overflow; previous?.focus(); };
  }, [modalOpen, confirmation, draft?.requestId, restoreDraft?.requestId, detail?.id, rulesOpen]);
  useEffect(() => {
    if (!modalOpen) return;
    const onKey = (event: KeyboardEvent) => {
      // A janela aberta (Modal) já trata o Esc; aqui só quando nenhuma tratou, senão a pergunta abre e fecha no mesmo toque.
      if (event.key === 'Escape' && !event.defaultPrevented && !mutation.isPending) { if (confirmation) refuseConfirmation(); else if (restoreDraft) closeRestoreDraft(); else if (draft) closeDraft(); else { setDetail(null); setRulesOpen(false); setError(''); } }
      if (event.key === 'Tab') {
        const nodes = [...document.querySelectorAll<HTMLElement>('[role="dialog"] button:not(:disabled), [role="dialog"] input:not(:disabled), [role="dialog"] select:not(:disabled), [role="dialog"] summary')];
        if (!document.activeElement?.closest('[role="dialog"]')) { event.preventDefault(); nodes[0]?.focus(); }
        else if (event.shiftKey && document.activeElement === nodes[0]) { event.preventDefault(); nodes.at(-1)?.focus(); }
        else if (!event.shiftKey && document.activeElement === nodes.at(-1)) { event.preventDefault(); nodes[0]?.focus(); }
      }
    };
    window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey);
  });
  const escolhaDoDia = draft && <label className="agenda-campo">Dia da semana<select className="input" value={draft.diaSemana} disabled={mutation.isPending} onChange={(event) => setDraft({ ...draft, diaSemana: Number(event.target.value) })}>{dias.map((dia, index) => <option key={dia} value={index}>{dia}</option>)}</select></label>;
  const abrirRepeticoes = () => { setError(''); setNotice(''); setShowArchived(false); setRulesOpen(true); };
  const mesAberto = <div className="agenda-mes">
    <button type="button" className="agenda-seta" aria-label="Mês anterior" onClick={() => navigate(-1)}><Icone nome="anterior" className="h-6 w-6" /></button>
    <span className="agenda-mes-nome" aria-live="polite">{first.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })}</span>
    <button type="button" className="agenda-seta" aria-label="Próximo mês" onClick={() => navigate(1)}><Icone nome="proximo" className="h-6 w-6" /></button>
  </div>;
  const resumoDoMes = !query.isError && <div className="flex flex-wrap items-center justify-between gap-x-3 px-1 text-sm text-ink-muted">
    {query.isFetching ? <span role="status">Carregando agendamentos…</span> : <span className="max-md:max-w-32">{displayedOccurrences.length} agendamento{displayedOccurrences.length === 1 ? '' : 's'} no mês</span>}
    {hiddenHistoryCount > 0 && <button type="button" className="agenda-historico" aria-pressed={showArchivedOccurrenceHistory} onClick={() => setShowArchivedOccurrenceHistory((visible) => !visible)}>{showArchivedOccurrenceHistory ? 'Ocultar histórico cancelado/arquivado' : `Mostrar histórico cancelado/arquivado (${hiddenHistoryCount})`}</button>}
  </div>;
  const diasAbertos = !query.isError && !query.isLoading && <div className="space-y-4">
    {view === 'Lista' && visibleDays.length === 0 && <p className="agenda-vazio">Nenhum agendamento neste mês.</p>}
    {visibleDays.map(([day, items]) => <section key={day} aria-label={labelDate(day)} className="space-y-2">
      <h3 className="px-1 font-bold">{labelDate(day)}</h3>
      {items.length === 0 ? <p className="agenda-vazio">Nenhum agendamento neste dia.</p> : <ul className="catalogo-lista">{items.map((item) => <li key={item.id}>
        {/* O nome do clique na trilha continua o de sempre, sem o término e o local que a linha passou a mostrar. */}
        <button type="button" className="agenda-item" data-audit={`${item.horaInicio || '—'} ${item.nome} ${estados[item.status]}${item.agendaId ? ' · Semanal' : ''} ›`} onClick={() => { setError(''); setDetail(item); }}>
          <span className="agenda-hora">{item.horaInicio || '—'}</span>
          <strong className="min-w-0 break-words">{item.nome}</strong>
          <span className="agenda-ate">{item.horaFim ? `até ${item.horaFim}` : ''}</span>
          <span className="agenda-dados"><Selo status={item.status} />{item.agendaId && <span>· Semanal</span>}{item.local && <span className="min-w-0 break-words">· {item.local}</span>}</span>
          <Icone nome="proximo" className="agenda-ir" />
        </button>
      </li>)}</ul>}
    </section>)}
  </div>;
  const linhaRepeticoes = <button type="button" className="agenda-linha" onClick={abrirRepeticoes}><Icone nome="repetir" className="h-6 w-6 shrink-0 text-brand-600" /><span className="min-w-0 flex-1">Agendamentos recorrentes ({agendas.length})</span><Icone nome="proximo" className="h-5 w-5 shrink-0 text-ink-muted" /></button>;
  return <section aria-label="Calendário de agendamentos" className="agenda min-w-0 space-y-4">
    <PageHeader title="Agenda" action={<div className="flex items-center gap-2">
      <div className="flex flex-1 rounded-xl bg-surface-lighter p-1" role="group" aria-label="Visualização">{(['Mês', 'Lista'] as const).map((option) => <button key={option} type="button" aria-pressed={view === option} className={`min-h-11 flex-1 rounded-lg px-4 text-sm font-medium ${view === option ? 'aba-aberta' : 'text-ink-muted'}`} onClick={() => setView(option)}>{option}</button>)}</div>
      <button type="button" className="touch-btn-secondary" onClick={() => { setMonth(today); setSelected(today); }}>Hoje</button>
      <button type="button" className="touch-btn-secondary hidden lg:block" onClick={abrirRepeticoes}>Agendamentos recorrentes ({agendas.length})</button>
      <button type="button" className="touch-btn-primary botao-flutuante" onClick={() => openDraft()}>+ Novo agendamento</button>
    </div>} />
    {notice && !rulesOpen && <p role="status" className="rounded-xl bg-success-soft p-3 text-sm text-ink">{notice}</p>}
    {query.isError && <div role="alert" className="alert-error flex flex-wrap items-center gap-3"><span>Não foi possível carregar a agenda.</span><button type="button" className="touch-btn-secondary" disabled={query.isFetching} onClick={() => void query.refetch()}>Tentar novamente</button></div>}
    {view === 'Mês' ? <div className="agenda-grade">
      <div className="agenda-cartao">
        {mesAberto}
        <div className="agenda-semana" aria-hidden="true">{['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'].map((day) => <span key={day}>{day}</span>)}</div>
        <div className="agenda-dias" aria-label="Dias do mês">{cells.map((day, index) => {
          if (day < 1 || day > length) return <div key={`empty-${index}`} aria-hidden="true" />;
          const key = `${inicio.slice(0, 8)}${String(day).padStart(2, '0')}`; const count = byDay.get(key)?.length ?? 0;
          return <button key={key} type="button" aria-label={`${labelDate(key)}, ${count} agendamentos`} aria-pressed={selected === key} aria-current={key === today ? 'date' : undefined} className={`agenda-dia ${count ? 'agenda-dia-marcado' : ''}`} onClick={() => setSelected(key)}><span>{day}</span><span className="agenda-pontos" aria-hidden="true">{Array.from({ length: Math.min(count, 3) }, (_, ponto) => <i key={ponto} />)}</span></button>;
        })}</div>
      </div>
      <div className="min-w-0 space-y-3">{diasAbertos}{linhaRepeticoes}{resumoDoMes}</div>
    </div> : <><div className="agenda-cartao agenda-cartao-mes">{mesAberto}</div>{resumoDoMes}{diasAbertos}{linhaRepeticoes}</>}
    <Modal open={rulesOpen && !confirmation} title={showArchived ? 'Repetições arquivadas' : 'Repetições'} onClose={() => { if (!mutation.isPending) setRulesOpen(false); }} footer={<button type="button" className="touch-btn-orange w-full" disabled={mutation.isPending} onClick={() => { setRulesOpen(false); setShowArchived(false); }}>Voltar</button>}>
      <p className="mb-4 text-sm text-ink-muted">Regras semanais. Somente as datas já agendadas aparecem no calendário.</p>
      {error && <div role="alert" className="alert-error mb-3">{error}</div>}
      {notice && <p role="status" className="mb-3 text-sm text-success">{notice}</p>}
      {query.isError && <p className="text-sm text-danger">Não foi possível carregar as repetições.</p>}
      {showArchived && archivedQuery.isLoading && <p role="status">Carregando arquivadas…</p>}
      {showArchived && archivedQuery.isError && <div role="alert" className="alert-error">Não foi possível carregar as arquivadas.<button type="button" className="touch-btn-secondary" onClick={() => void archivedQuery.refetch()}>Tentar novamente</button></div>}
      {!query.isError && displayedRules.length === 0 && !archivedQuery.isFetching && <p className="py-4 text-sm text-ink-muted">{showArchived ? 'Nenhuma repetição arquivada.' : 'Nenhuma repetição cadastrada.'}</p>}
      <ul className="space-y-3">{displayedRules.map((agenda) => <li key={agenda.id} className="agenda-regra">
        <strong className="break-words">{agenda.nome}</strong>
        <p className={`font-semibold ${agenda.ativa ? 'text-success' : 'text-orange-dark'}`}>{agenda.ativa ? 'Ativa — próximas datas são geradas automaticamente' : 'Pausada — nenhuma nova data será gerada'}</p>
        <p>{dias[agenda.diaSemana]} · {agenda.horaInicio}{agenda.archivedAt ? ' · Arquivada' : ''}</p>
        <p>{agenda._count?.ocorrencias === 0 ? 'Ainda sem datas agendadas · total em todos os períodos' : agenda._count ? `${agenda._count.ocorrencias} datas no total · todos os períodos (inclui canceladas)` : 'Contagem de datas indisponível'}</p>
        {!agenda.primeiraData ? <p className="text-orange-dark">Regra antiga sem início persistido. Ao retomar, informe a data explicitamente. O término pode ficar em aberto.</p> : <p>Período: {dataBr(agenda.primeiraData)} {agenda.ultimaData ? `até ${dataBr(agenda.ultimaData)}` : 'sem data de término'}.</p>}
        {!agenda.geracaoDesde && <p className="text-orange-dark">Esta regra ainda não tem uma referência de geração. Ao iniciar ou retomar, informe a data explicitamente; o início histórico e as ocorrências existentes serão preservados.</p>}
        {!showArchived && !agenda.ativa && <button type="button" className="touch-btn-soft mt-2 w-full" disabled={mutation.isPending} onClick={() => openRule(agenda, true)}>Ativar e gerar próximas datas</button>}
        {!showArchived && <div className="agenda-acoes"><button type="button" className="catalogo-acao" aria-label={`Editar repetição ${agenda.nome}`} disabled={mutation.isPending} onClick={() => openRule(agenda)}>Editar</button>{agenda.ativa && <button type="button" className="catalogo-acao" disabled={mutation.isPending} onClick={() => stop(agenda.id)}>Pausar repetição</button>}<button type="button" className="catalogo-acao" disabled={mutation.isPending} onClick={() => ask({ kind: 'archive', agendaId: agenda.id })}>Remover da lista</button></div>}
      </li>)}</ul>
      <button type="button" className="agenda-historico mt-2" onClick={() => setShowArchived(!showArchived)}>{showArchived ? 'Voltar à lista' : 'Ver arquivadas'}</button>
    </Modal>
    <Modal open={Boolean(detail) && !confirmation && !restoreDraft} title="Agendamento" onClose={() => { if (!mutation.isPending) setDetail(null); }} footer={<button type="button" className="touch-btn-orange w-full" disabled={mutation.isPending} onClick={() => setDetail(null)}>Voltar</button>}>
      {detail && <div className="space-y-4 pb-3">
        <div className="flex flex-wrap items-center gap-2"><h3 className="min-w-0 break-words text-lg font-semibold">{detail.nome}</h3><Selo status={detail.status} /></div>
        <div className="agenda-ficha">
          <p><Icone nome="data" /><span>{labelDate(detail.data)}</span></p>
          {detail.horaInicio && <p><Icone nome="hora" /><span>{detail.horaInicio}{detail.horaFim ? `–${detail.horaFim}` : ''}</span></p>}
          {detail.local && <p><Icone nome="local" /><span className="min-w-0 break-words">{detail.local}</span></p>}
        </div>
        {error && <div role="alert" className="alert-error">{error}</div>}
        {detail.bloqueio && <p className="flex gap-2 text-sm text-ink-muted"><Icone nome="travado" /><span>{detail.bloqueio}</span></p>}
        {detail.status === 'CANCELADA' ? <div className="grid gap-2"><button type="button" className="touch-btn-primary w-full" disabled={detail.podeRestaurar === false || mutation.isPending} onClick={() => restore(detail)}>Restaurar agendamento</button>{detail.bloqueioRestauracao && <p className="text-sm text-ink-muted">{detail.bloqueioRestauracao}</p>}</div> : <div className="grid gap-1"><button type="button" className="touch-btn-primary w-full" disabled={!detail.podeEditar || mutation.isPending} onClick={() => openDraft({ nome: detail.nome, data: detail.data, horaInicio: detail.horaInicio ?? '', horaFim: detail.horaFim ?? '', local: detail.local ?? '', ocorrenciaId: detail.id })}>Editar</button><button type="button" className="agenda-perigo" disabled={!detail.podeCancelar || mutation.isPending} onClick={() => cancel(detail)}>{detail.agendaId ? 'Cancelar este agendamento' : 'Cancelar agendamento'}</button></div>}
        {detailRule && <div className="agenda-regra">
          <p>Repetição: {detailRule.nome} · {detailRule.ativa ? 'Ativa' : 'Inativa'}. Interromper impede novas datas e mantém os agendamentos existentes.</p>
          <div className="agenda-acoes"><button type="button" className="catalogo-acao" disabled={mutation.isPending} onClick={() => openRule(detailRule)}>Editar repetição</button>{detailRule.ativa && <button type="button" className="catalogo-acao agenda-acao-perigo" disabled={mutation.isPending} onClick={() => stop(detailRule.id)}>Interromper a repetição</button>}</div>
        </div>}
      </div>}
    </Modal>
    <Modal open={Boolean(restoreDraft) && !confirmation} title="Restaurar agendamento" onClose={closeRestoreDraft} hideHeaderClose={mutation.isPending} closeOnBackdrop={!mutation.isPending} footer={<div className="grid grid-cols-2 gap-2"><button type="button" className="touch-btn-orange min-h-12" disabled={mutation.isPending} onClick={closeRestoreDraft}>Voltar</button><button type="submit" form="restore-agendamento-form" className="touch-btn-primary min-h-12" disabled={mutation.isPending}>{mutation.isPending ? 'Restaurando…' : 'Restaurar agendamento'}</button></div>}>
      {restoreDraft && <form id="restore-agendamento-form" className="space-y-4 pb-2" onSubmit={(event) => { event.preventDefault(); write(`/api/operacao/agenda/ocorrencias/${encodeURIComponent(restoreDraft.item.id)}/restaurar`, { requestId: restoreDraft.requestId, data: restoreDraft.data, horaInicio: restoreDraft.horaInicio, horaFim: restoreDraft.horaFim }, restoreDraft.item); }}>
        <p className="text-sm text-ink-muted">A restauração altera o mesmo registro para Programada. Caixa, comandas, pagamentos e estoque não serão alterados.</p>
        {error && <div role="alert" className="alert-error">{error}</div>}
        <label className="agenda-campo">Data<input type="date" className="input" required disabled={mutation.isPending} value={restoreDraft.data} onChange={(event) => setRestoreDraft({ ...restoreDraft, data: event.target.value })} /></label>
        <div className="agenda-horarios"><label className="agenda-campo">Horário de início<input type="time" className="input" required disabled={mutation.isPending} value={restoreDraft.horaInicio} onChange={(event) => setRestoreDraft({ ...restoreDraft, horaInicio: event.target.value })} /></label><label className="agenda-campo">Horário de término<input type="time" className="input" required disabled={mutation.isPending} value={restoreDraft.horaFim} onChange={(event) => setRestoreDraft({ ...restoreDraft, horaFim: event.target.value })} /></label></div>
      </form>}
    </Modal>
    <Modal open={Boolean(draft) && !confirmation} title={draft?.agendaId ? 'Editar repetição' : draft?.ocorrenciaId ? 'Editar agendamento' : 'Novo agendamento'} onClose={closeDraft} hideHeaderClose={mutation.isPending} closeOnBackdrop={!mutation.isPending} footer={<div className={`grid gap-2 ${draft?.agendaId ? 'grid-cols-1 sm:grid-cols-3' : 'grid-cols-2'}`}><button type="button" className="touch-btn-orange" disabled={mutation.isPending} onClick={closeDraft}>Voltar</button><button type="submit" form="agendamento-form" className="touch-btn-primary" disabled={mutation.isPending}>{mutation.isPending ? 'Salvando…' : 'Salvar alterações'}</button>{draft?.agendaId && rule?.ativa && <button type="button" className="touch-btn-secondary" disabled={mutation.isPending || JSON.stringify(draft) !== baseline} onClick={() => stop(rule.id)}>Pausar repetição</button>}{draft?.agendaId && rule && !rule.ativa && <button type="button" className="touch-btn-soft" disabled={mutation.isPending} onClick={() => saveDraft(true)}>{mutation.isPending ? 'Ativando…' : 'Salvar e ativar'}</button>}</div>}>
      {draft && <form id="agendamento-form" className="space-y-4 pb-2" onSubmit={(event) => { event.preventDefault(); saveDraft(false); }}>
        {error && <div role="alert" className="alert-error">{error}</div>}
        {rule && <p className={`rounded-xl p-3 text-sm font-semibold ${rule.ativa ? 'bg-success-soft text-success' : 'bg-orange-soft text-orange-dark'}`}>{rule.ativa ? 'Ativa — próximas datas são geradas automaticamente' : 'Pausada — nenhuma nova data será gerada'}</p>}
        {rule?.ativa && JSON.stringify(draft) !== baseline && <p className="text-sm text-ink-muted">Salve as alterações antes de pausar a repetição.</p>}
        <label className="agenda-campo">Nome<input className="input" value={draft.nome} maxLength={120} required disabled={mutation.isPending} onChange={(event) => setDraft({ ...draft, nome: event.target.value })} /></label>
        {!draft.agendaId && <label className="agenda-campo">{draft.repetirSemanalmente ? 'Primeira data para iniciar a geração' : 'Data'}<input type="date" className="input" value={draft.data} required disabled={mutation.isPending} onChange={(event) => setDraft({ ...draft, data: event.target.value, diaSemana: draft.repetirSemanalmente ? localDate(event.target.value).getDay() : draft.diaSemana })} /></label>}
        {draft.agendaId && draft.repetirSemanalmente && escolhaDoDia}
        <div className="agenda-horarios">
          <label className="agenda-campo">Horário de início<input type="time" className="input" value={draft.horaInicio} required={!preserveIncompleteLegacyTime} disabled={mutation.isPending} onChange={(event) => setDraft({ ...draft, horaInicio: event.target.value })} /></label>
          <label className="agenda-campo">Horário de término<input type="time" className="input" value={draft.horaFim} required={!preserveIncompleteLegacyTime} disabled={mutation.isPending} onChange={(event) => setDraft({ ...draft, horaFim: event.target.value })} /></label>
        </div>
        <label className="agenda-campo">Local (opcional)<input className="input" value={draft.local} maxLength={160} disabled={mutation.isPending} onChange={(event) => setDraft({ ...draft, local: event.target.value })} /></label>
        {!draft.ocorrenciaId && <label className="ajuste-escolha text-sm font-semibold"><input type="checkbox" checked={draft.repetirSemanalmente} disabled={Boolean(draft.agendaId) || mutation.isPending} onChange={(event) => setDraft({ ...draft, repetirSemanalmente: event.target.checked })} />Repetir semanalmente</label>}
        {draft.repetirSemanalmente && <div className="agenda-repeticao">
          {!draft.agendaId && <p className="text-sm text-ink-muted">A geração começa na data informada e cria somente o dia da semana selecionado, em janela de 90 dias.</p>}
          {!draft.agendaId && escolhaDoDia}
          <label className="ajuste-escolha text-sm font-semibold"><input type="checkbox" checked={draft.semFim} disabled={mutation.isPending} onChange={(event) => setDraft({ ...draft, semFim: event.target.checked })} />Sem data de término</label>
          {!draft.semFim && <label className="agenda-campo">Última data inclusiva<input type="date" className="input" value={draft.fim} min={draft.data || undefined} required disabled={mutation.isPending} onChange={(event) => setDraft({ ...draft, fim: event.target.value })} /></label>}
          {draft.activationRequested && !draft.geracaoDesde && <label className="agenda-campo">Gerar próximas datas a partir de<input type="date" className="input" value={draft.activationFrom ?? ''} disabled={mutation.isPending} onChange={(event) => setDraft({ ...draft, activationFrom: event.target.value })} /><span className="mt-1 block font-normal text-ink-muted">A data informa de onde começar a gerar. O início histórico e as datas existentes serão preservados.</span></label>}
          {rule && <p className="text-sm text-ink-muted">As mudanças valem para novas ocorrências. Datas existentes, comandas, caixas e pagamentos permanecem como estão.</p>}
          {rule && !rule.ativa && <p className="text-sm text-ink-muted">Salvar alterações mantém a repetição pausada. “Salvar e ativar” salva a definição e agenda as datas em uma única operação.</p>}
        </div>}
      </form>}
    </Modal>
    <Modal open={Boolean(confirmation)} title={confirmation?.kind === 'discard' ? 'Descartar alterações?' : confirmation?.kind === 'cancel' ? 'Cancelar agendamento?' : confirmation?.kind === 'restore' ? 'Restaurar agendamento?' : confirmation?.kind === 'stop' ? 'Pausar repetição?' : confirmation?.kind === 'resume' ? 'Retomar repetição?' : 'Remover repetição da lista?'} onClose={refuseConfirmation} aviso={confirmation?.kind === 'restore' || confirmation?.kind === 'resume' || confirmation?.kind === 'archive' ? 'info' : 'perigo'} hideHeaderClose footer={<div className="grid grid-cols-1 gap-2 sm:grid-cols-2"><button type="button" className="touch-btn-orange min-h-12" onClick={refuseConfirmation}>{confirmation?.kind === 'discard' ? 'Continuar editando' : 'Voltar'}</button><button type="button" disabled={confirmation?.kind === 'resume' && !confirmation.aPartirDe} className={confirmation?.kind === 'archive' || confirmation?.kind === 'restore' || confirmation?.kind === 'resume' ? 'touch-btn-primary min-h-12' : 'touch-btn-danger min-h-12'} onClick={acceptConfirmation}>{confirmation?.kind === 'discard' ? 'Descartar' : confirmation?.kind === 'cancel' ? 'Cancelar agendamento' : confirmation?.kind === 'restore' ? 'Restaurar agendamento' : confirmation?.kind === 'stop' ? 'Pausar repetição' : confirmation?.kind === 'resume' ? 'Retomar e agendar datas' : 'Remover da lista'}</button></div>}>
      {confirmation?.kind === 'resume' && !confirmation.aPartirDe && <label className="agenda-campo mb-3">Gerar próximas datas a partir de<input type="date" className="input" required value={confirmation.aPartirDe} onChange={(event) => setConfirmation({ ...confirmation, aPartirDe: event.target.value })} /><span className="mt-1 block font-normal text-ink-muted">Essa referência inicia a geração nesta mesma regra; não altera o início histórico nem datas já existentes.</span></label>}
      <p className="pb-3 text-sm leading-relaxed text-ink-muted">{confirmation?.kind === 'discard' ? 'As alterações ainda não salvas serão descartadas. Nenhum agendamento será enviado.' : confirmation?.kind === 'cancel' ? 'Somente este agendamento será cancelado. O registro e a auditoria serão preservados; a repetição não será interrompida.' : confirmation?.kind === 'restore' ? 'O mesmo registro voltará a Programada após uma nova validação de horário. A regra semanal, comandas, pagamentos, caixa e estoque não serão alterados.' : confirmation?.kind === 'stop' ? 'Novas datas não poderão ser geradas. As datas já existentes, comandas e caixa serão mantidos.' : confirmation?.kind === 'resume' ? 'A regra será ativada e serão agendadas apenas datas ainda ausentes na janela futura de 90 dias. Uma data final salva será respeitada. A retomada será registrada na auditoria; ocorrências existentes e canceladas serão preservadas.' : 'A regra será arquivada e poderá ser consultada em Ver arquivadas. Seu estado ativo/inativo será preservado. Nenhuma nova data será gerada; datas existentes, comandas, caixa, estoque e auditoria serão mantidos.'}</p>
    </Modal>
  </section>;
}
