import { useState, useMemo, useEffect, type FormEvent } from 'react';
import { avisar, confirmar } from '../lib/confirmar';
import { keepPreviousData, useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api, ApiError, formatCurrency, assetUrl } from '../lib/api';
import {
  CAIXA_ABERTO_ALERTA_MS,
  descreverVencimento,
  formatDataCivil,
  formatTempoAberto,
  tempoAbertoMs,
} from '../lib/admin-empresas';
import { Modal } from '../components/Modal';
import { iniciaisDoNome } from '../lib/iniciais';
import { Loading } from '../components/Loading';
import { IconLoja } from '../components/NavIcons';
import { ToggleAtivo } from '../components/ToggleAtivo';
import { LogoUploadField } from '../components/LogoUploadField';
import { PasswordWithConfirmFields, validatePasswordPair } from '../components/PasswordWithConfirmFields';

interface MetricasMes {
  chave: string;
  mes: string;
  faturamento: number;
  comandasAtendidas: number;
  tiposProduto: number;
  produtoMaisVende: string | null;
}

interface CaixaAberto {
  id: string;
  tipo: 'CAIXA' | 'EVENTO';
  local: string;
  abertoEm: string;
}

interface ContratoAdmin {
  dataInicio: string | null;
  diaVencimento: number | null;
  proximoVencimento: { data: string; diasRestantes: number } | null;
}

interface ModulosAdmin {
  cervejaria: boolean;
  operacao: boolean;
  operacaoControlaEstoque: boolean;
  operacaoTemCozinha: boolean;
}

interface CervejariaAdmin {
  id: string;
  nome: string;
  slug: string;
  ativo: boolean;
  logoUrl?: string | null;
  modulos: ModulosAdmin;
  metricasMes: MetricasMes;
  caixasAbertos: CaixaAberto[];
  contrato: ContratoAdmin;
  _count: { usuarios: number; eventos: number };
  usuarios: Array<{ id: string; nome: string; email: string }>;
}

function CervejariaLogo({ nome, logoUrl }: { nome: string; logoUrl?: string | null }) {
  const src = assetUrl(logoUrl);
  if (src) {
    return (
      <img
        src={src}
        alt=""
        data-brewery-branding
        className="h-10 w-10 rounded-xl object-contain bg-surface-lighter shrink-0"
      />
    );
  }
  return <span aria-hidden className="admin-logo">{iniciaisDoNome(nome)}</span>;
}

function useAgora(intervaloMs = 60_000): number {
  const [agora, setAgora] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setAgora(Date.now()), intervaloMs);
    return () => window.clearInterval(id);
  }, [intervaloMs]);
  return agora;
}

/** Um selo por caixa aberto. Aberto há mais de um dia costuma ser fechamento esquecido. */
function OperacaoStatus({ caixas, agora, localNoSelo = false }: { caixas: CaixaAberto[]; agora: number; localNoSelo?: boolean }) {
  if (caixas.length === 0) return <span className="admin-selo">Fechado</span>;
  return (
    <>
      {caixas.map((caixa) => {
        const ms = tempoAbertoMs(caixa.abertoEm, agora);
        const esquecido = ms >= CAIXA_ABERTO_ALERTA_MS;
        const local = `${caixa.tipo === 'EVENTO' ? 'Evento: ' : ''}${caixa.local}`;
        return (
          <span key={caixa.id} className="admin-operacao">
            <span
              className={`admin-selo ${esquecido ? 'admin-selo-atencao' : 'admin-selo-ok'}`}
              title={`Aberto em ${new Date(caixa.abertoEm).toLocaleString('pt-BR')}`}
            >
              {esquecido ? 'Aberto há' : 'Operando ·'} {formatTempoAberto(ms)}{localNoSelo ? ` · ${local}` : ''}
            </span>
            {!localNoSelo && <small>{local}</small>}
          </span>
        );
      })}
    </>
  );
}

const venceLogo = (contrato: ContratoAdmin) => (contrato.proximoVencimento?.diasRestantes ?? Infinity) <= 3;

function ContratoResumo({ contrato }: { contrato: ContratoAdmin }) {
  const vencimento = descreverVencimento(contrato.proximoVencimento);
  if (!contrato.dataInicio && !vencimento) return <span className="text-ink-muted">—</span>;
  return (
    <>
      {vencimento && <span className={venceLogo(contrato) ? 'font-semibold text-orange-dark' : ''}>{vencimento}</span>}
      {contrato.dataInicio && <small>Desde {formatDataCivil(contrato.dataInicio)}</small>}
    </>
  );
}

function ContratoFields({
  dataInicio,
  diaVencimento,
  onDataInicioChange,
  onDiaVencimentoChange,
}: {
  dataInicio: string;
  diaVencimento: string;
  onDataInicioChange: (valor: string) => void;
  onDiaVencimentoChange: (valor: string) => void;
}) {
  return (
    <>
      <div>
        <label className="label" htmlFor="contrato-inicio">Início do contrato</label>
        <input
          id="contrato-inicio"
          type="date"
          className="input"
          value={dataInicio}
          onChange={(e) => onDataInicioChange(e.target.value)}
        />
      </div>
      <div>
        <label className="label" htmlFor="contrato-vencimento">Dia de vencimento</label>
        <input
          id="contrato-vencimento"
          type="number"
          inputMode="numeric"
          min={1}
          max={31}
          placeholder="1 a 31"
          className="input"
          value={diaVencimento}
          onChange={(e) => onDiaVencimentoChange(e.target.value)}
        />
      </div>
    </>
  );
}

interface FormEmpresa {
  cervejariaNome: string;
  donoNome: string;
  donoEmail: string;
  donoSenha: string;
  donoSenhaConfirm: string;
  dataInicioContrato: string;
  diaVencimento: string;
}

/** Os mesmos campos servem para cadastrar e para editar; na edição a senha é opcional. */
function CamposEmpresa({ form, onChange, edicao = false }: { form: FormEmpresa; onChange: (form: FormEmpresa) => void; edicao?: boolean }) {
  return (
    <>
      <section className="admin-campos">
        <h3 className="admin-titulo">Empresa e proprietário</h3>
        <div className="admin-largo">
          <label className="label" htmlFor="empresa-nome">Nome da empresa</label>
          <input id="empresa-nome" className="input" value={form.cervejariaNome} onChange={(e) => onChange({ ...form, cervejariaNome: e.target.value })} required />
        </div>
        <div>
          <label className="label" htmlFor="empresa-dono">Nome do proprietário</label>
          <input id="empresa-dono" className="input" value={form.donoNome} onChange={(e) => onChange({ ...form, donoNome: e.target.value })} required />
        </div>
        <div>
          <label className="label" htmlFor="empresa-email">E-mail do proprietário</label>
          <input id="empresa-email" type="email" className="input" value={form.donoEmail} onChange={(e) => onChange({ ...form, donoEmail: e.target.value })} required />
        </div>
        <PasswordWithConfirmFields
          className={`admin-largo admin-senhas ${edicao ? 'admin-senhas-edicao' : ''}`}
          idPrefix="empresa"
          senha={form.donoSenha}
          confirmar={form.donoSenhaConfirm}
          onSenhaChange={(v) => onChange({ ...form, donoSenha: v })}
          onConfirmarChange={(v) => onChange({ ...form, donoSenhaConfirm: v })}
          senhaLabel={edicao ? 'Nova senha do proprietário (opcional)' : 'Senha inicial'}
          required={!edicao}
        />
      </section>
      <section className="admin-campos admin-contrato">
        <h3 className="admin-titulo">Contrato (opcional)</h3>
        <ContratoFields
          dataInicio={form.dataInicioContrato}
          diaVencimento={form.diaVencimento}
          onDataInicioChange={(v) => onChange({ ...form, dataInicioContrato: v })}
          onDiaVencimentoChange={(v) => onChange({ ...form, diaVencimento: v })}
        />
      </section>
    </>
  );
}

const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

export function AdminCervejariasPage() {
  const queryClient = useQueryClient();
  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState<CervejariaAdmin | null>(null);
  const [error, setError] = useState('');
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [mesSelecionado, setMesSelecionado] = useState('');
  const agora = useAgora();
  const [form, setForm] = useState({
    cervejariaNome: '',
    donoNome: '',
    donoEmail: '',
    donoSenha: '',
    donoSenhaConfirm: '',
    dataInicioContrato: '',
    diaVencimento: '',
  });
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [logoPreview, setLogoPreview] = useState<string | null>(null);

  useEffect(() => {
    if (!logoFile) return;
    const url = URL.createObjectURL(logoFile);
    setLogoPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [logoFile]);

  const resetForm = () => {
    setForm({
      cervejariaNome: '',
      donoNome: '',
      donoEmail: '',
      donoSenha: '',
      donoSenhaConfirm: '',
      dataInicioContrato: '',
      diaVencimento: '',
    });
    setLogoFile(null);
    setLogoPreview(null);
    setError('');
  };

  const openEdit = (c: CervejariaAdmin) => {
    setEditing(c);
    setForm({
      cervejariaNome: c.nome,
      donoNome: c.usuarios[0]?.nome ?? '',
      donoEmail: c.usuarios[0]?.email ?? '',
      donoSenha: '',
      donoSenhaConfirm: '',
      dataInicioContrato: c.contrato.dataInicio ?? '',
      diaVencimento: c.contrato.diaVencimento ? String(c.contrato.diaVencimento) : '',
    });
    setLogoFile(null);
    setLogoPreview(null);
    setError('');
  };

  const closeEdit = () => {
    setEditing(null);
    resetForm();
  };

  const { data: mesesDisponiveis } = useQuery({
    queryKey: ['admin-metricas-meses'],
    queryFn: () => api.get<{ meses: Array<{ chave: string; label: string }> }>('/api/admin/metricas/meses'),
    select: (data) => data.meses,
  });

  const { data: cervejarias, isLoading, isFetching, error: listError } = useQuery({
    queryKey: ['admin-cervejarias', mesSelecionado],
    queryFn: () => api.get<CervejariaAdmin[]>(
      `/api/admin/cervejarias${mesSelecionado ? `?mes=${encodeURIComponent(mesSelecionado)}` : ''}`,
    ),
    placeholderData: keepPreviousData,
    refetchInterval: 60_000,
  });

  const stats = useMemo(() => {
    if (!cervejarias) return { total: 0, ativas: 0, operando: 0, faturamentoMes: 0, comandasMes: 0 };
    return {
      total: cervejarias.length,
      ativas: cervejarias.filter((c) => c.ativo).length,
      operando: cervejarias.filter((c) => c.caixasAbertos.length > 0).length,
      faturamentoMes: cervejarias.reduce((s, c) => s + c.metricasMes.faturamento, 0),
      comandasMes: cervejarias.reduce((s, c) => s + c.metricasMes.comandasAtendidas, 0),
    };
  }, [cervejarias]);

  const contratoValido = () => {
    if (!form.diaVencimento) return true;
    const dia = Number(form.diaVencimento);
    return Number.isInteger(dia) && dia >= 1 && dia <= 31;
  };

  const handleCreate = (e: FormEvent) => {
    e.preventDefault();
    const pwdErr = validatePasswordPair(form.donoSenha, form.donoSenhaConfirm);
    if (pwdErr) {
      setError(pwdErr);
      return;
    }
    if (!contratoValido()) {
      setError('Dia de vencimento deve estar entre 1 e 31');
      return;
    }
    setError('');
    createMutation.mutate();
  };

  const handleUpdate = (e: FormEvent) => {
    e.preventDefault();
    const pwdErr = validatePasswordPair(form.donoSenha, form.donoSenhaConfirm, { optional: true });
    if (pwdErr) {
      setError(pwdErr);
      return;
    }
    if (!contratoValido()) {
      setError('Dia de vencimento deve estar entre 1 e 31');
      return;
    }
    setError('');
    updateMutation.mutate();
  };

  const createMutation = useMutation({
    mutationFn: () => {
      return api.post('/api/admin/cervejarias/provision', {
        nome: form.cervejariaNome,
        dono: { nome: form.donoNome, email: form.donoEmail, senha: form.donoSenha },
        dataInicioContrato: form.dataInicioContrato || null,
        diaVencimento: form.diaVencimento ? Number(form.diaVencimento) : null,
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin-cervejarias'] });
      setShowModal(false);
      resetForm();
    },
    onError: (err) => setError(err instanceof ApiError ? err.message : 'Erro ao cadastrar'),
  });

  const updateMutation = useMutation({
    mutationFn: () => {
      if (!editing) throw new Error('Nenhuma empresa selecionada');
      const data = new FormData();
      data.append('cervejariaNome', form.cervejariaNome);
      data.append('donoNome', form.donoNome);
      data.append('donoEmail', form.donoEmail);
      data.append('dataInicioContrato', form.dataInicioContrato);
      data.append('diaVencimento', form.diaVencimento);
      if (form.donoSenha) data.append('donoSenha', form.donoSenha);
      if (logoFile) data.append('logo', logoFile);
      return api.postFormData<CervejariaAdmin>(`/api/admin/cervejarias/${editing.id}`, data, { method: 'PATCH' });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin-cervejarias'] });
      closeEdit();
    },
    onError: (err) => setError(err instanceof ApiError ? err.message : 'Erro ao atualizar'),
  });

  const toggleMutation = useMutation({
    mutationFn: ({ id, ativo }: { id: string; ativo: boolean }) =>
      api.patch<CervejariaAdmin>(`/api/admin/cervejarias/${id}/ativo`, { ativo }),
    onMutate: ({ id }) => setTogglingId(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['admin-cervejarias'] }),
    onError: (err) => {
      void avisar('Não foi possível alterar o status da empresa', err instanceof ApiError ? err.message : undefined);
      queryClient.invalidateQueries({ queryKey: ['admin-cervejarias'] });
    },
    onSettled: () => setTogglingId(null),
  });

  const handleToggle = async (c: CervejariaAdmin) => {
    if (c.ativo && c.caixasAbertos.length > 0) {
      const locais = c.caixasAbertos.map((caixa) => caixa.local).join(', ');
      void avisar(`"${c.nome}" está com caixa aberto (${locais}).`, 'Feche o caixa antes de desativar a empresa.');
      return;
    }
    const ok = await confirmar(c.ativo
      ? { titulo: `Desativar "${c.nome}"?`, mensagem: 'Dono e atendentes serão desconectados e não poderão fazer login nem abrir caixa. Nenhum dado será apagado.', acao: 'Desativar', voltar: 'Voltar', tipo: 'perigo' }
      : { titulo: `Reativar "${c.nome}"?`, mensagem: 'Usuários vinculados poderão fazer login novamente.', acao: 'Reativar', voltar: 'Voltar', tipo: 'info' });
    if (ok) {
      toggleMutation.mutate({ id: c.id, ativo: !c.ativo });
    }
  };

  if (isLoading) return <Loading />;

  const interruptor = (c: CervejariaAdmin) => (
    <ToggleAtivo
      ativo={c.ativo}
      loading={togglingId === c.id}
      labelAtivo="Desativar empresa"
      labelInativo="Ativar empresa"
      onToggle={() => handleToggle(c)}
    />
  );
  const editar = (c: CervejariaAdmin) => (
    <button type="button" className="touch-btn-secondary admin-editar" onClick={() => openEdit(c)}>Editar</button>
  );
  const dono = (c: CervejariaAdmin) => [c.usuarios[0]?.nome, c.usuarios[0]?.email].filter(Boolean).join(' · ') || 'Sem proprietário';
  const aguardando = `transition-opacity ${isFetching ? 'opacity-70' : ''}`;

  return (
    <div className="admin-pagina admin-empresas">
      <div className="admin-cabecalho">
        <h1 className="page-title">Empresas</h1>
        <label className="sr-only" htmlFor="admin-mes">Mês das métricas</label>
        <select
          id="admin-mes"
          className="input admin-mes"
          value={mesSelecionado}
          onChange={(e) => setMesSelecionado(e.target.value)}
        >
          {(mesesDisponiveis ?? []).map((mes, index) => (
            <option key={mes.chave} value={index === 0 ? '' : mes.chave}>
              {mes.label}{index === 0 ? ' (atual)' : ''}
            </option>
          ))}
          {!mesesDisponiveis && <option value="">Mês atual</option>}
        </select>
        <button type="button" className="touch-btn-primary admin-nova" onClick={() => setShowModal(true)}>
          + Nova Empresa
        </button>
      </div>

      {listError && (
        <div className="alert-error">
          {listError instanceof ApiError ? listError.message : 'Não foi possível carregar as empresas'}
        </div>
      )}

      <dl className={`admin-resumo ${aguardando}`}>
        <div className="admin-resumo-maior"><dt>Faturamento do mês</dt><dd>{formatCurrency(stats.faturamentoMes)}</dd></div>
        <div className="admin-resumo-maior"><dt>Comandas</dt><dd>{stats.comandasMes}</dd></div>
        <div><dt>Empresas</dt><dd>{stats.total}</dd></div>
        <div><dt>Ativas</dt><dd>{stats.ativas}</dd></div>
        <div><dt>Operando<span> agora</span></dt><dd>{stats.operando}</dd></div>
      </dl>

      {cervejarias && cervejarias.length > 0 && (
        <div className={`admin-lista admin-tabela ${aguardando}`}>
          <table>
            <thead>
              <tr>
                <th>Empresa</th>
                <th>Operação</th>
                <th>Contrato</th>
                <th>Faturamento</th>
                <th>Mais vendido</th>
                <th>Ativa</th>
                <th><span className="sr-only">Ações</span></th>
              </tr>
            </thead>
            <tbody>
              {cervejarias.map((c) => (
                <tr key={c.id}>
                  <td>
                    <div className="flex items-center gap-3">
                      <CervejariaLogo nome={c.nome} logoUrl={c.logoUrl} />
                      <div className="min-w-0">
                        <b className={c.ativo ? '' : 'text-ink-muted'}>{c.nome}</b>
                        <small>{dono(c)}</small>
                      </div>
                    </div>
                  </td>
                  <td><OperacaoStatus caixas={c.caixasAbertos} agora={agora} /></td>
                  <td><ContratoResumo contrato={c.contrato} /></td>
                  <td className="whitespace-nowrap">
                    <b>{formatCurrency(c.metricasMes.faturamento)}</b>
                    <small>{plural(c.metricasMes.comandasAtendidas, 'comanda', 'comandas')}</small>
                  </td>
                  <td>
                    {c.metricasMes.produtoMaisVende ?? '—'}
                    <small>{plural(c.metricasMes.tiposProduto, 'produto', 'produtos')}</small>
                  </td>
                  <td>{interruptor(c)}</td>
                  <td>{editar(c)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className={`admin-lista admin-cartoes ${aguardando}`}>
        {cervejarias?.map((c) => {
          const vencimento = descreverVencimento(c.contrato.proximoVencimento);
          return (
            <article key={c.id} className="admin-cartao">
              <div className="flex items-center gap-3">
                <CervejariaLogo nome={c.nome} logoUrl={c.logoUrl} />
                <div className="min-w-0 flex-1">
                  <h2 className={`text-[1.0625rem] font-bold leading-tight ${c.ativo ? '' : 'text-ink-muted'}`}>{c.nome}</h2>
                  <p className="truncate text-sm text-ink-muted">{dono(c)}</p>
                </div>
                {interruptor(c)}
              </div>
              <div className="admin-selos">
                {!c.ativo && <span className="admin-selo admin-selo-perigo">Inativa</span>}
                <OperacaoStatus caixas={c.caixasAbertos} agora={agora} localNoSelo />
                {vencimento && <span className={`admin-selo ${venceLogo(c.contrato) ? 'admin-selo-atencao' : ''}`}>{vencimento}</span>}
                {c.contrato.dataInicio && <span className="admin-selo">Desde {formatDataCivil(c.contrato.dataInicio)}</span>}
              </div>
              <div className="admin-cartao-pe">
                <div className="min-w-0">
                  <p><b>{formatCurrency(c.metricasMes.faturamento)}</b> · {plural(c.metricasMes.comandasAtendidas, 'comanda', 'comandas')}</p>
                  <p className="truncate text-sm text-ink-muted">
                    {plural(c.metricasMes.tiposProduto, 'produto', 'produtos')}
                    {c.metricasMes.produtoMaisVende ? ` · mais vendido: ${c.metricasMes.produtoMaisVende}` : ''}
                  </p>
                </div>
                {editar(c)}
              </div>
            </article>
          );
        })}
      </div>

      {cervejarias?.length === 0 && (
        <div className="admin-lista card py-14 text-center">
          <IconLoja className="mx-auto mb-3 h-10 w-10 text-brand-600" />
          <p className="text-lg font-bold">Nenhuma empresa cadastrada</p>
          <p className="mb-5 mt-1 text-ink-muted">Comece cadastrando a primeira empresa do sistema</p>
          <button type="button" className="touch-btn-primary inline-block px-10" onClick={() => setShowModal(true)}>
            Cadastrar empresa
          </button>
        </div>
      )}

      <Modal open={showModal} onClose={() => { setShowModal(false); resetForm(); }} title="Cadastrar Empresa">
        <form onSubmit={handleCreate} className="space-y-4">
          {error && <div className="alert-error">{error}</div>}

          <CamposEmpresa form={form} onChange={setForm} />

          <p className="text-sm leading-relaxed text-ink-muted">
            A empresa começa vendendo por caixa. Estoque, cozinha e torneiras seguem o padrão do sistema e podem ser ajustados depois, nas configurações dela.
          </p>

          <button type="submit" className="touch-btn-primary w-full" disabled={createMutation.isPending}>
            {createMutation.isPending ? 'Cadastrando...' : 'Cadastrar'}
          </button>
        </form>
      </Modal>

      <Modal open={!!editing} onClose={closeEdit} title={`Editar — ${editing?.nome ?? ''}`}>
        <form onSubmit={handleUpdate} className="space-y-4">
          {error && <div className="alert-error">{error}</div>}

          <CamposEmpresa form={form} onChange={setForm} edicao />

          <LogoUploadField
            currentLogoUrl={editing?.logoUrl}
            newLogoPreview={logoPreview}
            onLogoSelect={(file) => {
              setLogoFile(file);
              if (!file) setLogoPreview(null);
            }}
            disabled={updateMutation.isPending}
            logoLabel={logoFile ? 'Trocar imagem selecionada' : 'Enviar nova logo'}
          />

          <button type="submit" className="touch-btn-primary w-full" disabled={updateMutation.isPending}>
            {updateMutation.isPending ? 'Salvando...' : 'Salvar alterações'}
          </button>
        </form>
      </Modal>
    </div>
  );
}
