import { Suspense } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { useTheme } from '../contexts/ThemeContext';
import { ConnectionStatus } from './ConnectionStatus';
import { AppLogo } from './AppLogo';
import { ThemeSegmentedControl } from './SettingsRow';
import { Loading } from './Loading';
import { IconLoja, IconSettings } from './NavIcons';

const navItems = [
  { path: '/admin/cervejarias', label: 'Empresas', Icon: IconLoja },
  { path: '/admin/configuracoes', label: 'Configurações', Icon: IconSettings },
];

export function AdminLayout({ children }: { children: React.ReactNode }) {
  const { usuario, logout } = useAuth();
  const { theme, setTheme } = useTheme();
  const location = useLocation();

  return (
    <div className="min-h-screen flex bg-canvas">
      <ConnectionStatus trackSocket={false} />

      <aside className="hidden md:flex md:w-60 shrink-0 flex-col border-r border-line bg-surface">
        <div className="flex items-center justify-center px-4 pb-2 pt-5">
          <AppLogo className="max-h-24 w-auto object-contain" />
        </div>

        <nav className="flex-1 p-4 space-y-1">
          {navItems.map((item) => {
            const active = location.pathname.startsWith(item.path);
            return (
              <Link
                key={item.path}
                to={item.path}
                aria-current={active ? 'page' : undefined}
                className={`flex min-h-12 items-center gap-3 rounded-2xl px-4 font-semibold transition-colors ${
                  active
                    ? 'bg-brand-50 text-brand-700'
                    : 'text-ink-muted hover:bg-surface-lighter hover:text-ink'
                }`}
              >
                <item.Icon className="h-6 w-6 shrink-0" />
                {item.label}
              </Link>
            );
          })}
        </nav>

        <div className="p-4">
          <ThemeSegmentedControl value={theme} onChange={setTheme} />
          <p className="mt-4 truncate text-sm font-semibold text-ink">{usuario?.nome}</p>
          <p className="mb-3 truncate text-sm text-ink-muted">{usuario?.email}</p>
          <button type="button" onClick={logout} className="touch-btn-secondary w-full">
            Sair
          </button>
        </div>
      </aside>

      <div className="flex-1 flex flex-col min-w-0 pb-20 md:pb-0">
        <header className="app-shell-header flex items-center justify-between gap-3 px-4 py-2.5 md:hidden">
          <div className="min-w-0">
            <p className="text-lg font-bold leading-tight text-ink">Admin</p>
            <p className="truncate text-sm text-ink-muted">{usuario?.nome}</p>
          </div>
          <button type="button" onClick={logout} className="-mr-2 min-h-11 shrink-0 rounded-xl px-3 font-semibold text-brand-600">Sair</button>
        </header>

        <main className="flex-1 w-full px-4 py-4 sm:px-6 md:py-7">
          {/* TAP-224: as telas do admin são lazy. */}
          <Suspense fallback={<Loading />}>{children}</Suspense>
        </main>
      </div>

      <nav
        aria-label="Administração"
        className="app-bottom-nav safe-area-pb md:hidden"
        style={{ height: 'calc(var(--bottom-nav-height) + env(safe-area-inset-bottom))' }}
      >
        <div className="flex h-[var(--bottom-nav-height)] items-stretch justify-around px-1">
          {navItems.map(({ path, label, Icon }) => {
            const active = location.pathname.startsWith(path);
            return (
              <Link
                key={path}
                to={path}
                aria-current={active ? 'page' : undefined}
                className={`barra-item flex min-w-0 flex-1 flex-col items-center justify-center gap-1 ${active ? 'text-brand-600' : 'text-ink-faint'}`}
              >
                <span className="barra-icone"><Icon className="h-6 w-6" strokeWidth={active ? 2 : 1.75} /></span>
                <span className="text-xs font-semibold leading-none">{label}</span>
              </Link>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
