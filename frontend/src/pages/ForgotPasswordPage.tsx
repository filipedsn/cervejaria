import { useState } from 'react';
import { Link } from 'react-router-dom';
import { AvisoDeEntrada } from '../components/AvisoDeEntrada';
import { IconEmail } from '../components/NavIcons';
import { api, ApiError } from '../lib/api';

export function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccess('');
    setLoading(true);
    try {
      const res = await api.post<{ message: string }>('/api/auth/forgot-password', { email });
      setSuccess(res.message);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao solicitar recuperação');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="login-shell fixed inset-0 flex min-h-dvh flex-col overflow-y-auto overscroll-none px-5 pb-[max(2rem,env(safe-area-inset-bottom))] pt-[max(2.5rem,env(safe-area-inset-top))]">
      <div className="mx-auto w-full max-w-sm py-6">
        <h1 className="entrar-titulo">Recuperar senha</h1>
        <p className="entrar-subtitulo mt-1">Enviaremos um link para seu e-mail</p>

        <form onSubmit={handleSubmit} className="mt-6 space-y-5">
          {error && <AvisoDeEntrada tipo="erro" role="alert">{error}</AvisoDeEntrada>}

          <div>
            <label htmlFor="email-recuperar" className="login-label mb-1.5 block text-sm font-medium">E-mail</label>
            <div className="entrar-campo">
              <IconEmail className="entrar-campo-icone" />
              <input
                id="email-recuperar"
                type="email"
                className="login-input com-icone w-full rounded-xl px-4 py-3.5 text-base outline-none focus:border-brand-400 focus:ring-2 focus:ring-brand-400/30"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                autoComplete="email"
                placeholder="seu@email.com"
              />
            </div>
          </div>

          {success && <AvisoDeEntrada tipo="ok" role="status">{success}</AvisoDeEntrada>}

          <button type="submit" className="login-btn-primary w-full" disabled={loading || !!success}>
            {loading ? 'Enviando...' : 'Enviar link'}
          </button>

          <Link to="/login" className="entrar-voltar login-link">
            Voltar ao login
          </Link>
        </form>
      </div>
    </div>
  );
}
