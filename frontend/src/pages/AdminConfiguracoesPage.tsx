import { useState, useEffect } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api, ApiError } from '../lib/api';
import { useTheme } from '../contexts/ThemeContext';
import { Loading } from '../components/Loading';
import { ThemeSegmentedControl } from '../components/SettingsRow';
import { ToggleAtivo } from '../components/ToggleAtivo';

interface AdminSettings {
  appUrl: string;
  smtp: {
    enabled: boolean;
    host: string;
    port: number;
    secure: boolean;
    user: string;
    from: string;
    passConfigured: boolean;
  };
  backup: {
    enabled: boolean;
    retentionDays: number;
    scheduleHour: number;
  };
  lastBackupAt: string | null;
  lastBackupFile: string | null;
  lastBackupSize: number | null;
  smtpSource: 'database' | 'env';
}

interface BackupFile {
  filename: string;
  size: number;
  createdAt: string;
}

type Tab = 'geral' | 'smtp' | 'backup';

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatDateTime(iso: string | null) {
  if (!iso) return '—';
  const data = new Date(iso);
  return `${data.toLocaleDateString('pt-BR')} às ${data.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`;
}

export function AdminConfiguracoesPage() {
  const queryClient = useQueryClient();
  const { theme, setTheme } = useTheme();
  const [tab, setTab] = useState<Tab>('geral');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [testEmail, setTestEmail] = useState('');

  const [appUrl, setAppUrl] = useState('');
  const [smtp, setSmtp] = useState({
    enabled: false,
    host: '',
    port: 587,
    secure: false,
    user: '',
    pass: '',
    from: '',
  });
  const [backup, setBackup] = useState({ enabled: true, retentionDays: 14, scheduleHour: 3 });

  const { data: settings, isLoading } = useQuery({
    queryKey: ['admin-settings'],
    queryFn: () => api.get<AdminSettings>('/api/admin/settings'),
  });

  const { data: backupsData } = useQuery({
    queryKey: ['admin-backups'],
    queryFn: () => api.get<{ files: BackupFile[] }>('/api/admin/settings/backups'),
    enabled: tab === 'backup',
  });

  useEffect(() => {
    if (settings) {
      setAppUrl(settings.appUrl);
      setSmtp({
        enabled: settings.smtp.enabled,
        host: settings.smtp.host,
        port: settings.smtp.port,
        secure: settings.smtp.secure,
        user: settings.smtp.user,
        pass: '',
        from: settings.smtp.from,
      });
      setBackup(settings.backup);
    }
  }, [settings]);

  const saveMutation = useMutation({
    mutationFn: () =>
      api.patch<AdminSettings>('/api/admin/settings', {
        appUrl,
        smtp: {
          ...smtp,
          pass: smtp.pass || undefined,
        },
        backup,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin-settings'] });
      queryClient.invalidateQueries({ queryKey: ['admin-backups'] });
      setSmtp((s) => ({ ...s, pass: '' }));
      setMessage('Configurações salvas com sucesso.');
      setError('');
    },
    onError: (err) => {
      setError(err instanceof ApiError ? err.message : 'Erro ao salvar');
      setMessage('');
    },
  });

  const testMutation = useMutation({
    mutationFn: () => api.post<{ message: string }>('/api/admin/settings/smtp/test', { email: testEmail }),
    onSuccess: (data: { message: string }) => {
      setMessage(data.message);
      setError('');
    },
    onError: (err) => {
      setError(err instanceof ApiError ? err.message : 'Falha no teste SMTP');
      setMessage('');
    },
  });

  const backupMutation = useMutation({
    mutationFn: () => api.post<{ message: string; file: BackupFile }>('/api/admin/settings/backups/run'),
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ['admin-settings'] });
      queryClient.invalidateQueries({ queryKey: ['admin-backups'] });
      setMessage(`${data.message}: ${data.file.filename} (${formatBytes(data.file.size)})`);
      setError('');
    },
    onError: (err) => {
      setError(err instanceof ApiError ? err.message : 'Erro ao executar backup');
      setMessage('');
    },
  });

  const tabs: { id: Tab; label: string }[] = [
    { id: 'geral', label: 'Geral' },
    { id: 'smtp', label: 'E-mail (SMTP)' },
    { id: 'backup', label: 'Backup' },
  ];

  if (isLoading) return <Loading />;

  return (
    <div className="admin-pagina max-w-3xl">
      <h1 className="page-title">Configurações</h1>

      {message && <div className="alert-success" role="status">{message}</div>}
      {error && <div className="alert-error" role="alert">{error}</div>}

      <div className="segmented-control">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            aria-pressed={tab === t.id}
            onClick={() => setTab(t.id)}
            className={`segmented-control-btn ${tab === t.id ? 'segmented-control-btn-active' : 'segmented-control-btn-inactive'}`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'geral' && (
        <>
          <div className="admin-bloco">
            <div className="admin-bloco-corpo">
              <label className="label" htmlFor="admin-url">Endereço público do app (APP_URL)</label>
              <input id="admin-url" className="input" value={appUrl} onChange={(e) => setAppUrl(e.target.value)} placeholder="http://localhost:5201" />
              <p className="admin-ajuda">Usado nos links de recuperação de senha enviados por e-mail.</p>
            </div>
          </div>
          {/* No computador o tema fica no menu lateral. */}
          <div className="admin-bloco md:hidden">
            <div className="admin-bloco-corpo">
              <p className="label">Aparência neste aparelho</p>
              <ThemeSegmentedControl value={theme} onChange={setTheme} />
            </div>
          </div>
        </>
      )}

      {tab === 'smtp' && (
        <>
          <div className="admin-bloco">
            <div className="ajuste-linha">
              <div className="min-w-0">
                <p className="font-semibold">Enviar e-mails pelo sistema</p>
                <p className="text-sm text-ink-muted">Usado na recuperação de senha</p>
              </div>
              <ToggleAtivo
                ativo={smtp.enabled}
                labelAtivo="Habilitar envio de e-mails via SMTP"
                labelInativo="Habilitar envio de e-mails via SMTP"
                onToggle={() => setSmtp({ ...smtp, enabled: !smtp.enabled })}
              />
            </div>
            <div className="admin-bloco-corpo admin-bloco-divisa">
              {settings?.smtpSource === 'env' && (
                <p className="admin-ajuda mb-3 mt-0">Hoje valem os dados do arquivo do servidor (.env). Ao salvar aqui, passam a valer estes.</p>
              )}
              <div className="admin-servidor">
                <div>
                  <label className="label" htmlFor="smtp-host">Servidor (host)</label>
                  <input id="smtp-host" className="input" value={smtp.host} onChange={(e) => setSmtp({ ...smtp, host: e.target.value })} placeholder="smtp.seudominio.com.br" />
                </div>
                <div>
                  <label className="label" htmlFor="smtp-porta">Porta</label>
                  <input id="smtp-porta" type="number" inputMode="numeric" className="input" value={smtp.port} onChange={(e) => setSmtp({ ...smtp, port: Number(e.target.value) })} />
                </div>
              </div>
              <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="label" htmlFor="smtp-usuario">Usuário</label>
                  <input id="smtp-usuario" className="input" value={smtp.user} onChange={(e) => setSmtp({ ...smtp, user: e.target.value })} />
                </div>
                <div>
                  <label className="label" htmlFor="smtp-senha">Senha</label>
                  <input
                    id="smtp-senha"
                    type="password"
                    className="input"
                    value={smtp.pass}
                    onChange={(e) => setSmtp({ ...smtp, pass: e.target.value })}
                    placeholder={settings?.smtp.passConfigured ? '•••••••• (deixe vazio para manter)' : ''}
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="label" htmlFor="smtp-remetente">Remetente</label>
                  <input id="smtp-remetente" className="input" value={smtp.from} onChange={(e) => setSmtp({ ...smtp, from: e.target.value })} placeholder="Quiver Tap <noreply@seudominio.com.br>" />
                </div>
              </div>
              <div className="mt-4 flex items-center justify-between gap-4">
                <p className="font-semibold">Conexão segura SSL/TLS (porta 465)</p>
                <ToggleAtivo
                  ativo={smtp.secure}
                  labelAtivo="SSL/TLS (porta 465)"
                  labelInativo="SSL/TLS (porta 465)"
                  onToggle={() => setSmtp({ ...smtp, secure: !smtp.secure })}
                />
              </div>
            </div>
          </div>
          <div className="admin-bloco">
            <div className="admin-bloco-corpo">
              <label className="label" htmlFor="smtp-teste">Enviar e-mail de teste</label>
              <div className="flex flex-col gap-3 sm:flex-row">
                <input id="smtp-teste" type="email" className="input sm:flex-1" value={testEmail} onChange={(e) => setTestEmail(e.target.value)} placeholder="seu@email.com" />
                <button
                  type="button"
                  className="touch-btn-secondary shrink-0"
                  disabled={testMutation.isPending || !testEmail}
                  onClick={() => testMutation.mutate()}
                >
                  {testMutation.isPending ? 'Enviando...' : 'Testar SMTP'}
                </button>
              </div>
            </div>
          </div>
        </>
      )}

      {tab === 'backup' && (
        <>
          <div className="admin-bloco">
            <div className="admin-bloco-corpo">
              <p className="font-semibold">Último backup</p>
              <p className="mb-4 text-sm text-ink-muted">
                {settings?.lastBackupAt
                  ? `${formatDateTime(settings.lastBackupAt)}${settings.lastBackupFile ? ` · ${formatBytes(settings.lastBackupSize ?? 0)}` : ''}`
                  : 'Nenhum backup feito por aqui ainda'}
              </p>
              <button
                type="button"
                className="touch-btn-primary w-full"
                disabled={backupMutation.isPending}
                onClick={() => backupMutation.mutate()}
              >
                {backupMutation.isPending ? 'Executando backup...' : 'Executar backup agora'}
              </button>
            </div>
          </div>
          <div className="admin-bloco">
            <div className="ajuste-linha">
              <p className="font-semibold">Backups habilitados</p>
              <ToggleAtivo
                ativo={backup.enabled}
                labelAtivo="Backups habilitados"
                labelInativo="Backups habilitados"
                onToggle={() => setBackup({ ...backup, enabled: !backup.enabled })}
              />
            </div>
            <div className="admin-bloco-corpo admin-bloco-divisa">
              <div className="grid grid-cols-2 items-end gap-3">
                <div>
                  <label className="label" htmlFor="backup-dias">Guardar por (dias)</label>
                  <input id="backup-dias" type="number" inputMode="numeric" min={1} max={365} className="input" value={backup.retentionDays} onChange={(e) => setBackup({ ...backup, retentionDays: Number(e.target.value) })} />
                </div>
                <div>
                  <label className="label" htmlFor="backup-hora">Horário (0 a 23 h)</label>
                  <input id="backup-hora" type="number" inputMode="numeric" min={0} max={23} className="input" value={backup.scheduleHour} onChange={(e) => setBackup({ ...backup, scheduleHour: Number(e.target.value) })} />
                </div>
              </div>
              <p className="admin-ajuda">Os mais antigos são apagados sozinhos. O horário fica só anotado: ele ainda não inicia o backup.</p>
            </div>
          </div>
          {backupsData?.files && backupsData.files.length > 0 && (
            <section>
              <h2 className="admin-titulo mb-2">Arquivos disponíveis</h2>
              <ul className="admin-bloco divide-y divide-line">
                {backupsData.files.map((f) => (
                  <li key={f.filename} className="ajuste-linha">
                    <div className="min-w-0">
                      <p className="font-semibold">{formatDateTime(f.createdAt)}</p>
                      <p className="truncate text-sm text-ink-muted">{f.filename} · {formatBytes(f.size)}</p>
                    </div>
                    <a
                      href={`/api/admin/settings/backups/${encodeURIComponent(f.filename)}`}
                      className="touch-btn-secondary admin-editar"
                      download
                    >
                      Baixar
                    </a>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}

      <button
        type="button"
        className="touch-btn-primary w-full sm:w-auto sm:min-w-56 sm:justify-self-start"
        disabled={saveMutation.isPending}
        onClick={() => saveMutation.mutate()}
      >
        {saveMutation.isPending ? 'Salvando...' : 'Salvar configurações'}
      </button>
    </div>
  );
}
