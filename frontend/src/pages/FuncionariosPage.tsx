import { useRef, useState, type FormEvent } from 'react';
import { confirmar } from '../lib/confirmar';
import { useLocation } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api, ApiError } from '../lib/api';
import type { Usuario } from '../types';
import { AcessosDialog, PermissoesAgrupadas } from '../components/PermissoesAgrupadas';
import { Loading } from '../components/Loading';
import { iniciaisDoNome } from '../lib/iniciais';
import { PageHeader } from '../components/PageHeader';
import { validatePasswordPair } from '../components/PasswordWithConfirmFields';

const CLASSE_NOVO_ATENDENTE = 'touch-btn-soft w-full';

export function FuncionariosPage({ embedded }: { embedded?: boolean } = {}) {
  const queryClient = useQueryClient();
  const location = useLocation();
  const inOperacao = location.pathname.startsWith('/operacao');
  const [showModal, setShowModal] = useState(false);
  const saving = useRef(false);
  const [editor, setEditor] = useState<{ usuario: Usuario; original: string[]; draft: string[] } | null>(null);
  const [editorError, setEditorError] = useState('');
  const [error, setError] = useState('');
  const [form, setForm] = useState({
    nome: '',
    email: '',
    senha: '',
    senhaConfirm: '',
    permissoesOperacao: [] as string[],
  });

  const { data: funcionarios, isLoading } = useQuery({
    queryKey: ['funcionarios'],
    queryFn: () => api.get<Usuario[]>('/api/usuarios'),
  });

  const createMutation = useMutation({
    mutationFn: () =>
      api.post('/api/usuarios', {
        nome: form.nome,
        email: form.email,
        senha: form.senha,
        permissoesOperacao: form.permissoesOperacao,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['funcionarios'] });
      setShowModal(false);
      setForm({ nome: '', email: '', senha: '', senhaConfirm: '', permissoesOperacao: [] });
      setError('');
    },
    onError: (err) => setError(err instanceof ApiError ? err.message : 'Erro ao cadastrar'),
    onSettled: () => { saving.current = false; },
  });

  const permissoesMutation = useMutation({
    mutationFn: ({ id, permissoesOperacao }: { id: string; permissoesOperacao: string[] }) =>
      api.patch<Partial<Usuario>>(`/api/usuarios/${id}/permissoes-operacao`, { permissoesOperacao }),
    onSettled: () => { saving.current = false; },
    onSuccess: (confirmed, { id }) => {
      queryClient.setQueryData<Usuario[]>(['funcionarios'], current => current?.map(user => user.id === id ? { ...user, ...confirmed } : user));
      queryClient.invalidateQueries({ queryKey: ['funcionarios'] });
      setEditor(null);
      setEditorError('');
    },
    onError: (err) => {
      setEditorError(err instanceof ApiError ? err.message : 'Erro ao atualizar permissão');
    },
  });

  const discardEditor = () => {
    if (saving.current) return;
    setEditor(null);
    setEditorError('');
  };
  const closeEditor = async () => {
    if (saving.current) return;
    const dirty = editor && (editor.draft.length !== editor.original.length || editor.draft.some(key => !editor.original.includes(key)));
    if (!dirty || await confirmar({ titulo: 'Descartar as alterações de acessos?', acao: 'Descartar', voltar: 'Continuar editando', tipo: 'perigo' })) discardEditor();
  };
  const discardCreate = () => {
    if (saving.current) return;
    setShowModal(false);
    setForm({ nome: '', email: '', senha: '', senhaConfirm: '', permissoesOperacao: [] });
    setError('');
  };
  const closeCreate = async () => {
    if (saving.current) return;
    const dirty = form.nome || form.email || form.senha || form.senhaConfirm || form.permissoesOperacao.length;
    if (!dirty || await confirmar({ titulo: 'Descartar as alterações do cadastro?', acao: 'Descartar', voltar: 'Continuar editando', tipo: 'perigo' })) discardCreate();
  };
  const savePermissions = () => {
    if (!editor || saving.current) return;
    saving.current = true;
    setEditorError('');
    permissoesMutation.mutate({ id: editor.usuario.id, permissoesOperacao: [...editor.draft] });
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (saving.current) return;
    const pwdErr = validatePasswordPair(form.senha, form.senhaConfirm);
    if (pwdErr) {
      setError(pwdErr);
      return;
    }
    setError('');
    saving.current = true;
    createMutation.mutate();
  };

  if (isLoading) return <Loading />;

  return (
    <div className="space-y-6">
      {!embedded ? (
        <PageHeader
          title="Funcionários"
          subtitle={inOperacao ? 'Cadastre atendentes do operacao' : 'Cadastre atendentes da sua cervejaria'}
          action={
            <button type="button" className="touch-btn-primary" onClick={() => setShowModal(true)}>
              + Novo Atendente
            </button>
          }
        />
      ) : null}

      {error && !showModal && <div className="alert-error">{error}</div>}
      <div className="clientes-lista" data-testid="employee-list">
        {funcionarios?.map((f) => (
          <div key={f.id} className="flex items-center justify-between gap-2.5 px-3.5 py-2.5">
            <span className="cliente-avatar" aria-hidden="true">{iniciaisDoNome(f.nome)}</span>
            <div className="min-w-0 flex-1">
              <p className={`font-bold ${f.papel === 'DONO' ? 'break-words' : 'truncate'}`} title={f.nome}>{f.nome}</p>
              <p className={`text-sm text-ink-muted ${f.papel === 'DONO' ? 'break-words' : 'truncate'}`} title={f.email}>{f.email}</p>
            </div>
            {f.papel === 'DONO' ? (
              <span className="shrink-0 rounded-full bg-brand-50 px-2.5 py-1 text-xs font-semibold text-brand-600">{'Propriet\u00e1rio'}</span>
            ) : (
              <button type="button" className="touch-btn-secondary flex min-h-11 min-w-11 shrink-0 items-center justify-center whitespace-nowrap px-3"
                aria-label={`Gerenciar acessos de ${f.nome}`}
                onClick={() => { const permissions = [...(f.permissoesOperacao ?? [])]; setEditorError(''); setEditor({ usuario: f, original: permissions, draft: [...permissions] }); }}>
                Acessos
              </button>
            )}
          </div>
        ))}
      </div>

      {embedded && (
        <button type="button" className={CLASSE_NOVO_ATENDENTE} onClick={() => setShowModal(true)}>
          + Novo Atendente
        </button>
      )}

      {editor && <AcessosDialog title="Gerenciar acessos" onClose={closeEditor} hideCloseButton footer={
        <>
        {editorError && <div role="alert" className="alert-error mb-3">{editorError}</div>}
        <div className="grid grid-cols-2 gap-3">
          <button type="button" className="touch-btn-orange min-h-12" disabled={permissoesMutation.isPending} onClick={closeEditor}>Voltar</button>
          <button type="button" className="touch-btn-primary min-h-12" disabled={permissoesMutation.isPending} onClick={savePermissions}>{permissoesMutation.isPending ? 'Salvando...' : 'Salvar'}</button>
        </div>
        </>}>
        <div className="mb-4 min-w-0 break-words"><p className="font-bold">{editor.usuario.nome}</p><p className="text-sm text-ink-muted">{editor.usuario.email} · Atendente</p></div>
        <PermissoesAgrupadas permissions={editor.draft} disabled={permissoesMutation.isPending} onChange={draft => setEditor(current => current ? { ...current, draft } : current)} />
      </AcessosDialog>}

      {showModal && <AcessosDialog onClose={closeCreate} title="Novo Atendente" footer={
        <div className="grid grid-cols-2 gap-3">
          <button type="button" className="touch-btn-secondary min-h-12" disabled={createMutation.isPending} onClick={discardCreate}>Cancelar</button>
          <button type="submit" form="novo-atendente" className="touch-btn-primary min-h-12" disabled={createMutation.isPending}>{createMutation.isPending ? 'Cadastrando...' : 'Cadastrar'}</button>
        </div>}>

        <form id="novo-atendente" onSubmit={handleSubmit} className="space-y-4">
          {error && <div role="alert" className="alert-error">{error}</div>}

          <div>
            <label className="label" htmlFor="atendente-nome">Nome</label>
            <input id="atendente-nome" className="input" value={form.nome} onChange={(e) => setForm({ ...form, nome: e.target.value })} required />
          </div>
          <div>
            <label className="label" htmlFor="atendente-email">E-mail</label>
            <input id="atendente-email" type="email" className="input" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required />
          </div>
          <div>
            <label className="label" htmlFor="atendente-senha">Senha inicial</label>
            <input id="atendente-senha" type="password" className="input" autoComplete="new-password" minLength={6} required
              value={form.senha} onChange={e => setForm({ ...form, senha: e.target.value })} />
          </div>
          <div>
            <label className="label" htmlFor="atendente-confirmar">Confirmar senha</label>
            <input id="atendente-confirmar" type="password" className="input" autoComplete="new-password" minLength={6} required
              value={form.senhaConfirm} onChange={e => setForm({ ...form, senhaConfirm: e.target.value })} />
          </div>

          <PermissoesAgrupadas permissions={form.permissoesOperacao} disabled={createMutation.isPending} onChange={permissoesOperacao => setForm({ ...form, permissoesOperacao })} />
        </form>
      </AcessosDialog>}
    </div>
  );
}
