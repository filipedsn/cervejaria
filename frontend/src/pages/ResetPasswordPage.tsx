import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { AvisoDeEntrada } from '../components/AvisoDeEntrada';
import { api, ApiError } from '../lib/api';
import { saveLoginNotice } from '../lib/auth-session';

import { PasswordWithConfirmFields, validatePasswordPair } from '../components/PasswordWithConfirmFields';

export function ResetPasswordPage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const token = searchParams.get('token') ?? '';

  const [senha, setSenha] = useState('');
  const [confirmar, setConfirmar] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    const pwdErr = validatePasswordPair(senha, confirmar);
    if (pwdErr) {
      setError(pwdErr);
      return;
    }
    if (!token) {
      setError('Link inválido. Solicite um novo.');
      return;
    }

    setLoading(true);
    try {
      await api.post('/api/auth/reset-password', { token, senha });
      saveLoginNotice('Senha redefinida! Faça login.', 'ok');
      navigate('/login');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao redefinir senha');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="login-shell fixed inset-0 flex min-h-dvh flex-col overflow-y-auto overscroll-none px-5 pb-[max(2rem,env(safe-area-inset-bottom))] pt-[max(2.5rem,env(safe-area-inset-top))]">
      <div className="mx-auto w-full max-w-sm py-6">
        <h1 className="entrar-titulo">Nova senha</h1>

        <form onSubmit={handleSubmit} className="mt-6 space-y-5">
          {error && <AvisoDeEntrada tipo="erro" role="alert">{error}</AvisoDeEntrada>}

          <PasswordWithConfirmFields
            senha={senha}
            confirmar={confirmar}
            onSenhaChange={setSenha}
            onConfirmarChange={setConfirmar}
            senhaLabel="Nova senha"
            required
            idPrefix="nova-senha"
            labelClassName="login-label mb-1.5 block text-sm font-medium"
            inputClassName="login-input w-full rounded-xl px-4 py-3.5 text-base outline-none focus:border-brand-400 focus:ring-2 focus:ring-brand-400/30"
            senhaPlaceholder="Mínimo de 6 caracteres"
            confirmPlaceholder="Repita a senha"
          />

          <button type="submit" className="login-btn-primary w-full" disabled={loading}>
            {loading ? 'Salvando...' : 'Redefinir senha'}
          </button>

          <Link to="/login" className="entrar-voltar login-link">
            Voltar ao login
          </Link>
        </form>
      </div>
    </div>
  );
}
