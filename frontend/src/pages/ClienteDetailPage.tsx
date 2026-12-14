import { useState, useEffect, useRef } from 'react';
import { useParams, useSearchParams, useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api, ApiError, formatCurrency, formatMl } from '../lib/api';
import { formatPhone } from '../lib/phone';
import { formatPersonName, formatPersonNameInput } from '../lib/person-name';
import type { AnonimizarClienteResponse, Cliente, ClienteHistoricoResponse, UnirClientesResponse } from '../types';
import { useAuth } from '../contexts/AuthContext';
import { PageHeader } from '../components/PageHeader';
import { Loading } from '../components/Loading';
import { EmptyState } from '../components/EmptyState';
import { ExcluirClienteModal } from '../components/ExcluirClienteModal';
import { AnonimizarClienteModal } from '../components/AnonimizarClienteModal';
import { UnirClienteModal } from '../components/UnirClienteModal';
import { Modal } from '../components/Modal';

const CADASTRO_LABELS: Record<string, string> = {
  STAFF: 'Equipe',
  AUTO_ATENDIMENTO: 'Auto-atendimento',
  COMANDA: 'Comanda',
};

function formatDateTime(iso: string | null | undefined) {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('pt-BR', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function ClienteDetailPage() {
  const { id } = useParams<{ id: string }>();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { isDono } = useAuth();
  const queryClient = useQueryClient();
  const [editMode, setEditMode] = useState(false);
  const [nome, setNome] = useState('');
  const [telefone, setTelefone] = useState('');
  const [email, setEmail] = useState('');
  const [observacoes, setObservacoes] = useState('');
  const [optInMarketing, setOptInMarketing] = useState(false);
  const [error, setError] = useState('');
  const [deleteError, setDeleteError] = useState('');
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [showMergeModal, setShowMergeModal] = useState(false);
  const [showAnonimizarModal, setShowAnonimizarModal] = useState(false);
  const [anonimizarError, setAnonimizarError] = useState('');
  const [anonimizarSuccess, setAnonimizarSuccess] = useState('');
  const [mergeError, setMergeError] = useState('');
  const [mergeSuccess, setMergeSuccess] = useState('');
  const [histPage, setHistPage] = useState(1);
  const autoEditDone = useRef(false);

  const { data: cliente, isLoading } = useQuery({
    queryKey: ['cliente', id],
    queryFn: () => api.get<Cliente>(`/api/clientes/${id}`),
    enabled: !!id,
    staleTime: 0,
    refetchOnMount: 'always',
  });

  const { data: historico, isLoading: histLoading } = useQuery({
    queryKey: ['cliente-historico', id, histPage],
    queryFn: () =>
      api.get<ClienteHistoricoResponse>(`/api/clientes/${id}/historico?page=${histPage}&limit=10`),
    enabled: !!id,
  });

  const saveMutation = useMutation({
    mutationFn: (body: Record<string, unknown>) => api.patch<Cliente>(`/api/clientes/${id}`, body),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['cliente', id] });
      queryClient.invalidateQueries({ queryKey: ['clientes-list'] });
      setEditMode(false);
      setError('');
    },
    onError: (err) => {
      setError(err instanceof ApiError ? err.message : 'Erro ao salvar');
    },
  });

  const deleteMutation = useMutation({
    mutationFn: () => api.delete(`/api/clientes/${id}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['clientes-list'] });
      setShowDeleteModal(false);
      navigate('/clientes');
    },
    onError: (err) => {
      setShowDeleteModal(false);
      setDeleteError(err instanceof ApiError ? err.message : 'Erro ao excluir cliente');
    },
  });

  const anonimizarMutation = useMutation({
    mutationFn: () => api.post<AnonimizarClienteResponse>(`/api/clientes/${id}/anonimizar`, {}),
    onSuccess: (data) => {
      queryClient.setQueryData(['cliente', id], data);
      queryClient.invalidateQueries({ queryKey: ['cliente', id] });
      queryClient.invalidateQueries({ queryKey: ['clientes-list'] });
      setShowAnonimizarModal(false);
      setAnonimizarSuccess(
        data.anonimizacao.jaAnonimizado
          ? 'Este cliente já estava anonimizado.'
          : `Dados pessoais apagados. ${data.anonimizacao.comandasMantidas} venda(s) mantida(s) no histórico.`,
      );
    },
    onError: (err) => {
      setShowAnonimizarModal(false);
      setAnonimizarError(err instanceof ApiError ? err.message : 'Erro ao anonimizar cliente');
    },
  });

  const mergeMutation = useMutation({
    mutationFn: (fonteId: string) =>
      api.post<UnirClientesResponse>(`/api/clientes/${id}/unir`, { fonteId }),
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ['cliente', id] });
      queryClient.invalidateQueries({ queryKey: ['cliente-historico', id] });
      queryClient.invalidateQueries({ queryKey: ['clientes-list'] });
      setShowMergeModal(false);
      setMergeError('');
      setMergeSuccess(
        `Cliente unido com sucesso (${data.comandasMovidas} comanda(s) transferida(s)).`,
      );
      setHistPage(1);
    },
    onError: (err) => {
      setMergeError(err instanceof ApiError ? err.message : 'Erro ao unir clientes');
    },
  });

  useEffect(() => {
    if (autoEditDone.current || searchParams.get('edit') !== '1' || !cliente) return;
    autoEditDone.current = true;
    setNome(cliente.nome);
    setTelefone(cliente.telefone ? formatPhone(cliente.telefone) : '');
    setEmail(cliente.email ?? '');
    setObservacoes(cliente.observacoes ?? '');
    setOptInMarketing(cliente.optInMarketing ?? false);
    setEditMode(true);
    setError('');
  }, [searchParams, cliente]);

  const startEdit = () => {
    if (!cliente) return;
    setNome(cliente.nome);
    setTelefone(cliente.telefone ? formatPhone(cliente.telefone) : '');
    setEmail(cliente.email ?? '');
    setObservacoes(cliente.observacoes ?? '');
    setOptInMarketing(cliente.optInMarketing ?? false);
    setEditMode(true);
    setError('');
  };

  const handleDelete = () => {
    if (!cliente) return;
    setDeleteError('');
    setShowDeleteModal(true);
  };

  const confirmDelete = () => {
    setDeleteError('');
    deleteMutation.mutate();
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    saveMutation.mutate({
      nome: formatPersonName(nome),
      telefone: telefone ? formatPhone(telefone) : null,
      ...(isDono
        ? {
            email: email.trim() || null,
            observacoes: observacoes.trim() || null,
            optInMarketing,
          }
        : {}),
    });
  };

  if (isLoading || !cliente) return <Loading />;

  const stats = cliente.estatisticas;

  return (
    <div className="space-y-5 pb-6">
      <PageHeader
        title={cliente.nome}
        titleExtra={!cliente.telefone ? <span className="badge-warning">Sem telefone</span> : undefined}
      />

      {mergeSuccess && <div className="alert-success">{mergeSuccess}</div>}

      <div className="grid grid-cols-2 gap-3">
        <div className="card text-center">
          <p className="text-xs text-ink-muted uppercase tracking-wide">Visitas</p>
          <p className="text-2xl font-bold text-brand-600">{stats?.totalComandasFechadas ?? 0}</p>
        </div>
        <div className="card text-center">
          <p className="text-xs text-ink-muted uppercase tracking-wide">Total recebido</p>
          <p className="text-2xl font-bold text-brand-600">{formatCurrency(stats?.totalGasto ?? 0)}</p>
        </div>
        <div className="card text-center">
          <p className="text-xs text-ink-muted uppercase tracking-wide">Chope líquido lançado</p>
          <p className="text-2xl font-bold">{formatMl(stats?.totalMlChope ?? 0)}</p>
        </div>
        <div className="card text-center">
          <p className="text-xs text-ink-muted uppercase tracking-wide">Última visita</p>
          <p className="text-sm font-semibold mt-2">{formatDateTime(stats?.ultimaVisitaEm)}</p>
        </div>
        {(cliente.valorPendente ?? 0) > 0 && (
          <div className="card col-span-2 border-orange/40 bg-orange-soft text-center">
            <p className="text-xs font-semibold uppercase tracking-wide text-orange-dark">Saldo pendente</p>
            <p className="mt-1 text-2xl font-bold text-orange-dark">{formatCurrency(cliente.valorPendente ?? 0)}</p>
            <p className="mt-1 text-xs text-ink-muted">Será incluído no total gasto conforme os pagamentos forem recebidos.</p>
          </div>
        )}
      </div>

      <div className="card space-y-2">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-bold">Dados</h2>
          {!editMode && cliente.anonimizado && <span className="badge-warning">Anonimizado (LGPD)</span>}
          {!editMode && !cliente.anonimizado && (
            <div className="flex gap-2">
              {isDono && (
                <button
                  type="button"
                  className="touch-btn-secondary touch-btn-sm"
                  onClick={() => {
                    setMergeError('');
                    setShowMergeModal(true);
                  }}
                >
                  Unir
                </button>
              )}
              <button type="button" className="touch-btn-secondary touch-btn-sm" onClick={() => startEdit()}>
                Editar
              </button>
              {isDono && (
                <button
                  type="button"
                  className="touch-btn-secondary touch-btn-sm"
                  disabled={anonimizarMutation.isPending}
                  onClick={() => {
                    setAnonimizarError('');
                    setAnonimizarSuccess('');
                    setShowAnonimizarModal(true);
                  }}
                >
                  Anonimizar
                </button>
              )}
              {isDono && cliente.podeExcluir && (
                <button
                  type="button"
                  className="touch-btn-danger touch-btn-sm"
                  disabled={deleteMutation.isPending}
                  onClick={handleDelete}
                >
                  {deleteMutation.isPending ? 'Excluindo...' : 'Excluir'}
                </button>
              )}
            </div>
          )}
        </div>

        {editMode ? (
          <form onSubmit={handleSave} className="space-y-3">
            {error && <div className="alert-error">{error}</div>}
            <div>
              <label className="label">Nome</label>
              <input className="input" value={nome} onChange={(e) => setNome(formatPersonNameInput(e.target.value))} required />
            </div>
            <div>
              <label className="label">Telefone</label>
              <input
                className="input"
                value={telefone}
                onChange={(e) => setTelefone(formatPhone(e.target.value))}
                placeholder="(11) 9 9999-9999"
              />
            </div>
            {isDono && (
              <>
                <div>
                  <label className="label">E-mail</label>
                  <input
                    className="input"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                </div>
                <div>
                  <label className="label">Observações</label>
                  <textarea
                    className="input min-h-[80px]"
                    value={observacoes}
                    onChange={(e) => setObservacoes(e.target.value)}
                  />
                </div>
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={optInMarketing}
                    onChange={(e) => setOptInMarketing(e.target.checked)}
                  />
                  Aceita comunicações de marketing
                </label>
              </>
            )}
            <button type="submit" className="touch-btn-primary w-full" disabled={saveMutation.isPending}>
              {saveMutation.isPending ? 'Salvando...' : 'Salvar'}
            </button>
          </form>
        ) : (
          <dl className="space-y-2 text-sm">
            <div className="flex justify-between gap-2 items-center">
              <dt className="text-ink-muted">Telefone</dt>
              <dd className="flex items-center gap-2">
                {cliente.telefone ? formatPhone(cliente.telefone) : '—'}
                {!cliente.telefone && <span className="badge-warning">Sem telefone</span>}
              </dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-ink-muted">E-mail</dt>
              <dd>{cliente.email || '—'}</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-ink-muted">Origem</dt>
              <dd>{CADASTRO_LABELS[cliente.cadastradoVia ?? 'COMANDA'] ?? cliente.cadastradoVia}</dd>
            </div>
            {cliente.observacoes && (
              <div>
                <dt className="text-ink-muted mb-1">Observações</dt>
                <dd className="text-ink">{cliente.observacoes}</dd>
              </div>
            )}
            <div className="flex justify-between gap-2">
              <dt className="text-ink-muted">Cliente desde</dt>
              <dd>{formatDateTime(cliente.createdAt)}</dd>
            </div>
          </dl>
        )}

        {anonimizarSuccess && <div className="alert-success">{anonimizarSuccess}</div>}

        {!editMode && isDono && !cliente.anonimizado && !cliente.podeExcluir && cliente.motivoExclusao && (
          <p className="text-sm text-ink-muted mt-2 leading-relaxed">{cliente.motivoExclusao}</p>
        )}

        {!editMode && (
          <button
            type="button"
            className="touch-btn-orange w-full mt-2"
            onClick={() => navigate('/clientes')}
          >
            Voltar
          </button>
        )}
      </div>

      <section className="space-y-3">
        <h2 className="font-bold text-lg">Histórico de consumo</h2>
        {histLoading && <Loading />}
        {!histLoading && historico?.items.length === 0 && (
          <EmptyState title="Nenhuma comanda fechada ainda" />
        )}
        {historico?.items.map((item) => (
          <article key={item.id} className="card space-y-2">
            <div className="flex justify-between gap-2">
              <div>
                <p className="font-semibold">{item.ocorrencia?.nome ?? item.evento?.nome ?? `Caixa · ${item.pontoVenda?.nome ?? 'PDV'}`}</p>
                <p className="text-xs text-ink-muted">
                  {item.ocorrencia ? `Ocorrência ${new Date(`${item.ocorrencia.data}T12:00:00`).toLocaleDateString('pt-BR')} · ` : ''}
                  {item.evento?.local ? `${item.evento.local} · ` : ''}{formatDateTime(item.fechadaEm)}
                  {item.status === 'CANCELADA' ? ' · Comanda cancelada' : ''}
                </p>
              </div>
              <div className="shrink-0 text-right">
                <p className="font-bold text-brand-600">Recebido: {formatCurrency(item.total)}</p>
                <p className="text-xs text-ink-muted">Lançado: {formatCurrency(item.totalComanda)}</p>
                {item.desconto > 0 && <p className="text-xs text-ink-muted">Desconto: {formatCurrency(item.desconto)}</p>}
                {item.valorPendente > 0 && (
                  <p className="mt-0.5 text-xs font-semibold text-orange-dark">Pendente: {formatCurrency(item.valorPendente)}</p>
                )}
              </div>
            </div>
            <ul className="text-sm text-ink-muted space-y-0.5">
              {item.itens.map((i) => (
                <li key={i.id}>
                  {i.quantidade}x {i.produto}
                  {i.volumeMl > 1 ? ` (${i.volumeMl} ml)` : ''} — {formatCurrency(i.subtotal)}
                  {i.canceladoEm ? ' · Cancelado (fora do consumo líquido)' : i.cancelamentoPendenteEm ? ' · Cancelamento pendente (fora do consumo líquido)' : i.statusEntrega === 'ENTREGUE' ? ' · Entregue' : ' · Lançado'}
                </li>
              ))}
            </ul>
            <p className="text-xs text-ink-faint">O consumo líquido conta itens lançados sem cancelamento; “entregue” identifica o estado da cozinha.</p>
          </article>
        ))}
        {historico && historico.pagination.pages > 1 && (
          <div className="flex justify-between items-center gap-2">
            <button
              type="button"
              className="touch-btn-secondary touch-btn-sm"
              disabled={histPage <= 1}
              onClick={() => setHistPage((p) => p - 1)}
            >
              Anterior
            </button>
            <span className="text-sm text-ink-muted">
              {histPage} / {historico.pagination.pages}
            </span>
            <button
              type="button"
              className="touch-btn-secondary touch-btn-sm"
              disabled={histPage >= historico.pagination.pages}
              onClick={() => setHistPage((p) => p + 1)}
            >
              Próxima
            </button>
          </div>
        )}
      </section>

      {editMode && (
        <button
          type="button"
          className="touch-btn-orange w-full"
          onClick={() => navigate('/clientes')}
        >
          Voltar
        </button>
      )}

      <ExcluirClienteModal
        open={showDeleteModal}
        clienteNome={cliente.nome}
        pending={deleteMutation.isPending}
        onClose={() => setShowDeleteModal(false)}
        onConfirm={confirmDelete}
      />

      <AnonimizarClienteModal
        open={showAnonimizarModal}
        clienteNome={cliente.nome}
        pending={anonimizarMutation.isPending}
        onClose={() => setShowAnonimizarModal(false)}
        onConfirm={() => anonimizarMutation.mutate()}
      />

      <UnirClienteModal
        open={showMergeModal}
        destino={cliente}
        pending={mergeMutation.isPending}
        error={mergeError}
        onClose={() => {
          if (mergeMutation.isPending) return;
          setShowMergeModal(false);
          setMergeError('');
        }}
        onConfirm={(fonteId) => mergeMutation.mutate(fonteId)}
      />

      <Modal
        open={!!deleteError}
        onClose={() => setDeleteError('')}
        title="Não foi possível excluir"
        aviso="atencao"
        footer={
          <button
            type="button"
            className="touch-btn-primary w-full min-h-14"
            onClick={() => setDeleteError('')}
          >
            Entendi
          </button>
        }
      >
        <p className="text-ink-soft leading-relaxed">{deleteError}</p>
      </Modal>

      <Modal
        open={!!anonimizarError}
        onClose={() => setAnonimizarError('')}
        title="Não foi possível anonimizar"
        aviso="atencao"
        footer={
          <button
            type="button"
            className="touch-btn-primary w-full min-h-14"
            onClick={() => setAnonimizarError('')}
          >
            Entendi
          </button>
        }
      >
        <p className="text-ink-soft leading-relaxed">{anonimizarError}</p>
      </Modal>
    </div>
  );
}
