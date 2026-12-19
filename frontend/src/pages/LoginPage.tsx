import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AppLogo } from '../components/AppLogo';
import { InstallAppBanner } from '../components/InstallAppBanner';
import { AvisoDeEntrada } from '../components/AvisoDeEntrada';
import { IconCadeado, IconEmail, IconEye, IconEyeOff } from '../components/NavIcons';
import { useAuth } from '../contexts/AuthContext';
import { clearLoginNotice, readLoginNotice } from '../lib/auth-session';

export function LoginPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [remember, setRemember] = useState(false);
  const [error, setError] = useState('');
  // Aviso que veio de fora do login (empresa desativada): some ao tentar entrar de novo.
  const [aviso, setAviso] = useState(() => readLoginNotice());
  // Confirmação da senha nova: também vale uma vez só.
  const [confirmacao, setConfirmacao] = useState(() => readLoginNotice('ok'));
  useEffect(clearLoginNotice, []);
  const [loading, setLoading] = useState(false);
  const { login } = useAuth();
  const navigate = useNavigate();

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setAviso('');
    setConfirmacao('');
    setLoading(true);
    try {
      await login(email, password);
      navigate('/');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao entrar');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="login-shell fixed inset-0 flex min-h-dvh flex-col overflow-y-auto overscroll-none px-5 pb-[max(2rem,env(safe-area-inset-bottom))] pt-[max(2.5rem,env(safe-area-inset-top))]">
      <div className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center py-6">
        <InstallAppBanner variant="login" />
        <div className="mb-6 flex flex-col items-center text-center">
          <AppLogo className="h-36 w-full max-w-full object-contain sm:h-40" />
          <h1 className="entrar-titulo mt-4">Entrar no Quiver Tap</h1>
          <p className="entrar-subtitulo mt-1">Use o e-mail e a senha da sua equipe.</p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-5">
          {confirmacao && <AvisoDeEntrada tipo="ok" role="status">{confirmacao}</AvisoDeEntrada>}
          {aviso && <AvisoDeEntrada tipo="atencao" role="alert">{aviso}</AvisoDeEntrada>}
          {error && <AvisoDeEntrada tipo="erro" role="alert">{error}</AvisoDeEntrada>}

          <div>
            <label htmlFor="email" className="login-label mb-1.5 block text-sm font-medium">
              E-mail
            </label>
            <div className="entrar-campo">
              <IconEmail className="entrar-campo-icone" />
              <input
                id="email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                className="login-input com-icone w-full rounded-xl px-4 py-3.5 text-base outline-none focus:border-brand-400 focus:ring-2 focus:ring-brand-400/30"
                placeholder="seu@email.com"
              />
            </div>
          </div>

          <div>
            <label htmlFor="password" className="login-label mb-1.5 block text-sm font-medium">
              Senha
            </label>
            <div className="entrar-campo">
              <IconCadeado className="entrar-campo-icone" />
              <input
                id="password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                className="login-input com-icone w-full rounded-xl px-4 py-3.5 pr-12 text-base outline-none focus:border-brand-400 focus:ring-2 focus:ring-brand-400/30"
                placeholder="Sua senha"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                className="absolute right-1 top-1/2 inline-flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-lg text-white/60 hover:text-white"
                aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
              >
                {showPassword ? <IconEyeOff /> : <IconEye />}
              </button>
            </div>
          </div>

          <div className="flex items-center justify-between gap-3 text-sm">
            <label className="flex min-h-11 cursor-pointer items-center gap-2 text-white/85">
              <input
                type="checkbox"
                checked={remember}
                onChange={(e) => setRemember(e.target.checked)}
                className="h-5 w-5 rounded border-white/30 bg-white/10 accent-brand-400"
              />
              Lembrar-me
            </label>
            <Link to="/forgot-password" className="login-link inline-flex min-h-11 items-center font-semibold hover:underline">
              Esqueci minha senha?
            </Link>
          </div>

          <button type="submit" disabled={loading} className="login-btn-primary w-full">
            {loading ? 'Entrando…' : 'Entrar'}
          </button>
        </form>

        <p className="mt-8 text-center text-sm leading-relaxed text-white/60">
          Ainda não tem uma conta? Fale com o administrador da sua empresa.
        </p>
      </div>
    </div>
  );
}
