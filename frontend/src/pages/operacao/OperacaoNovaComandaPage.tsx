import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useMutation, useQuery } from '@tanstack/react-query';
import { api, ApiError, formatCurrency } from '../../lib/api';
import { formatPhone } from '../../lib/phone';
import { formatPersonName, formatPersonNameInput } from '../../lib/person-name';
import { MobileActionBar } from '../../components/MobileActionBar';
import { PageHeader } from '../../components/PageHeader';
import { useOperacaoContexto } from '../../hooks/useOperacaoContexto';
import { usePollInterval } from '../../hooks/usePollInterval';
import { useTrabalhoEmAndamento } from '../../hooks/useTrabalhoEmAndamento';
import type { CaixaResposta, ComandaOperacao } from '../../lib/operacao';
import type { Cliente, ClienteListResponse } from '../../types';

function isPhoneValid(value: string) { return value.replace(/\D/g, '').length >= 10; }

function iniciais(nome: string) {
  const partes = nome.trim().split(/\s+/);
  return `${partes[0]?.[0] ?? ''}${partes.length > 1 ? partes.at(-1)![0] : ''}`.toUpperCase();
}

function ClienteResumo({ cliente, novo }: { cliente: Cliente | null; novo: boolean }) {
  if (novo) return <div className="rounded-2xl bg-surface-lighter px-4 py-3 text-sm text-ink-soft">Este telefone ainda não está cadastrado. Será criado ao abrir a comanda.</div>;
  if (!cliente) return null;
  return (
    <div className="card space-y-3">
      <div className="flex items-center gap-3">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-brand-50 text-sm font-bold text-brand-700" aria-hidden>{iniciais(cliente.nome)}</span>
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold">{cliente.nome}</p>
          <p className="text-sm text-ink-muted">Cliente cadastrado</p>
        </div>
        <Link to={`/clientes/${cliente.id}`} className="inline-flex min-h-11 shrink-0 items-center text-sm font-semibold text-brand-600 hover:underline">Ver perfil</Link>
      </div>
      {!cliente.telefone && <p className="text-sm text-warn">Cadastro legado — o telefone informado será vinculado.</p>}
      <div className="grid grid-cols-3 gap-2 border-t border-line pt-3 text-sm">
        <div><p className="text-xs text-ink-muted">Visitas</p><p className="font-bold tabular-nums">{cliente.estatisticas?.totalComandasFechadas ?? 0}</p></div>
        <div><p className="text-xs text-ink-muted">Total gasto</p><p className="font-bold tabular-nums">{formatCurrency(cliente.estatisticas?.totalGasto ?? cliente.totalGasto ?? 0)}</p></div>
        <div><p className="text-xs text-ink-muted">Última visita</p><p className="font-bold tabular-nums">{cliente.estatisticas?.ultimaVisitaEm ? new Date(cliente.estatisticas.ultimaVisitaEm).toLocaleDateString('pt-BR') : '—'}</p></div>
      </div>
    </div>
  );
}

export function OperacaoNovaComandaPage() {
  const navigate = useNavigate();
  const { contexto } = useOperacaoContexto();
  const pontoAtivo = contexto.ativo ? contexto.pontosVenda[0]?.id || '' : '';
  const [nome, setNome] = useState('');
  const [telefone, setTelefone] = useState('');
  const [nameSearch, setNameSearch] = useState('');
  const [selectedCliente, setSelectedCliente] = useState<Cliente | null>(null);
  const [nomeEditado, setNomeEditado] = useState(false);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [erro, setErro] = useState('');
  // TAP-225: nome ou telefone digitados seguram a atualização do app.
  useTrabalhoEmAndamento(Boolean(nome.trim()) || /\d/.test(telefone));
  const phoneRef = useRef<HTMLInputElement>(null);
  const lastAutoPhone = useRef<string | null>(null);
  const phoneDigits = telefone.replace(/\D/g, '');
  const phoneValid = isPhoneValid(telefone);
  const pollMs = usePollInterval(30_000);

  const caixaQuery = useQuery({
    queryKey: ['operacao-caixa', pontoAtivo],
    queryFn: () => api.get<CaixaResposta>(`/api/operacao/caixa?pontoVendaId=${pontoAtivo}`),
    enabled: Boolean(pontoAtivo), refetchInterval: pollMs,
  });
  const caixaData = caixaQuery.data;
  const caixaAberto = caixaData?.sessao?.status === 'ABERTO';
  const { data: nameData } = useQuery({
    queryKey: ['clientes-search-name', nameSearch],
    queryFn: () => api.get<ClienteListResponse>(`/api/clientes?q=${encodeURIComponent(nameSearch)}&limit=8`),
    enabled: nameSearch.length >= 2,
  });
  const { data: phoneData, isFetching: phoneLoading } = useQuery({
    queryKey: ['cliente-by-phone', phoneDigits],
    queryFn: async () => (await api.get<ClienteListResponse>(`/api/clientes?q=${encodeURIComponent(phoneDigits)}&limit=1`)).items[0] ?? null,
    enabled: phoneDigits.length >= 10,
  });
  const clienteExistente = phoneValid && !phoneLoading ? phoneData ?? null : null;
  const clienteAtivo = selectedCliente ?? clienteExistente;
  const clienteNovo = phoneValid && !phoneLoading && !phoneData && !selectedCliente;
  const linkingLegacy = Boolean(selectedCliente && !selectedCliente.telefone);
  const canSubmit = Boolean(nome.trim() && !phoneLoading && (phoneValid || selectedCliente) && caixaAberto && !caixaQuery.isError);

  useEffect(() => { phoneRef.current?.focus(); }, []);
  useEffect(() => {
    if (!phoneValid || phoneLoading || !phoneData) return;
    if (!nomeEditado || lastAutoPhone.current !== phoneDigits) {
      setNome(phoneData.nome); setNomeEditado(false); lastAutoPhone.current = phoneDigits;
    }
  }, [phoneData, phoneLoading, phoneValid, phoneDigits, nomeEditado]);

  const abrir = useMutation({
    mutationFn: () => api.post<ComandaOperacao>('/api/operacao/comandas', {
      pontoVendaId: pontoAtivo,
      tipo: 'APELIDO',
      identificador: formatPersonName(nome),
      clienteNome: formatPersonName(nome),
      ...(phoneValid ? { clienteTelefone: formatPhone(telefone) } : {}),
      ...(selectedCliente ? { clienteId: selectedCliente.id } : {}),
      itens: [],
    }),
    onSuccess: (comanda) => navigate(`/operacao/comandas/${comanda.id}`),
    onError: (err) => {
      if (err instanceof ApiError && err.status === 409 && typeof err.body?.comandaId === 'string') return navigate(`/operacao/comandas/${err.body.comandaId}`);
      setErro(err instanceof ApiError ? err.message : 'Não foi possível abrir a comanda');
    },
  });

  const selectCliente = (cliente: Cliente) => {
    setNome(cliente.nome); setNameSearch(''); setShowSuggestions(false); setNomeEditado(false); lastAutoPhone.current = null;
    if (cliente.telefone) setTelefone(formatPhone(cliente.telefone));
    else { setSelectedCliente(cliente); setTelefone(''); phoneRef.current?.focus(); }
  };

  return (
    <div className="page-with-action-bar space-y-4">
      {caixaQuery.isError && <div role="alert" className="alert-error">Nao foi possivel consultar o caixa. Volte a tela de comandas e tente novamente.</div>}
      <PageHeader title="Nova comanda" subtitle="Identifique o cliente. Os itens são lançados na tela seguinte." backTo="/operacao/comandas" backLabel="Comandas" />
      {!caixaAberto && !caixaQuery.isError && pontoAtivo && <div className="alert-error">Caixa fechado. Abra o caixa na tela de comandas para continuar.</div>}
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (!canSubmit) return; setErro(''); abrir.mutate(); }}>
        {erro && <div className="alert-error">{erro}</div>}
        <div>
          <label className="label" htmlFor="nova-comanda-telefone">Telefone</label>
          <input id="nova-comanda-telefone" ref={phoneRef} className="input" type="tel" inputMode="numeric" autoComplete="tel" value={telefone} onChange={(e) => setTelefone(formatPhone(e.target.value))} placeholder="(11) 9 9999-9999" required={!selectedCliente || linkingLegacy} />
          <p className="mt-1 text-xs text-ink-muted">Identifica ou cadastra o cliente. Se já existir, o nome será preenchido automaticamente.</p>
        </div>
        <div className="relative">
          <label className="label" htmlFor="nova-comanda-nome">Nome do cliente</label>
          <input
            id="nova-comanda-nome"
            className="input"
            value={nome}
            onChange={(e) => {
              const formatted = formatPersonNameInput(e.target.value);
              setNome(formatted); setNameSearch(formatted); setShowSuggestions(true); setNomeEditado(true);
              if (selectedCliente && formatPersonName(formatted) !== formatPersonName(selectedCliente.nome)) setSelectedCliente(null);
            }}
            onFocus={() => nameSearch.length >= 2 && setShowSuggestions(true)}
            placeholder="Digite o nome..."
            required
            autoComplete="off"
          />
          {showSuggestions && (nameData?.items ?? []).length > 0 && (
            <div className="absolute z-10 mt-1 w-full overflow-hidden rounded-2xl border border-line bg-surface shadow-xl">
              {nameData!.items.map((c) => (
                <button key={c.id} type="button" className="w-full border-b border-line px-4 py-3 text-left last:border-0 hover:bg-surface-lighter" onMouseDown={(e) => e.preventDefault()} onClick={() => selectCliente(c)}>
                  <span className="font-medium">{c.nome}</span>
                  {c.telefone && <span className="ml-2 text-sm text-ink-muted">{formatPhone(c.telefone)}</span>}
                </button>
              ))}
            </div>
          )}
        </div>
        {clienteAtivo && <ClienteResumo cliente={clienteAtivo} novo={false} />}
        {clienteNovo && <ClienteResumo cliente={null} novo />}
        <MobileActionBar className="flex gap-2 !space-y-0">
          <button type="button" className="touch-btn-secondary shrink-0" onClick={() => navigate('/operacao/comandas')}>Cancelar</button>
          <button type="submit" className="touch-btn-primary min-w-0 flex-1" disabled={abrir.isPending || !canSubmit}>{abrir.isPending ? 'Abrindo...' : 'Abrir comanda'}</button>
        </MobileActionBar>
      </form>
    </div>
  );
}
