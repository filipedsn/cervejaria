import { useState, useEffect } from 'react';
import { Link, useLocation, Outlet } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '../contexts/AuthContext';
import { api, logoAssetUrl } from '../lib/api';
import type { CaixaResposta } from '../lib/operacao';
import { ConnectionStatus } from './ConnectionStatus';
import { AccountMenu, UserAvatarButton } from './AccountMenu';
import { PdvPortalQrButton } from './PdvPortalQrButton';
import { OperacaoMontagemChopeHeaderButton } from './OperacaoMontagemChopeHeaderButton';
import {
  CAIXA_NAV_ITEMS,
  getCervejariaNavItems,
  getOperacaoNavItems,
  getComplementaryNavItems,
  getOperationalModeNavItems,
  isOperacaoNavActive,
  IconTrophy,
} from './NavIcons';
import { usePedidoAlertSound } from '../hooks/usePedidoAlertSound';
import { useAtendimentoBalcao } from '../hooks/useAtendimentoBalcao';
import { useOperacaoContexto } from '../hooks/useOperacaoContexto';

function isNavActive(path: string, current: string, exact?: boolean) {
  if (path === '/configuracoes') return current.startsWith('/configuracoes');
  if (path === '/clientes') return current.startsWith('/clientes');
  if (exact) return current === path;
  return current.startsWith(path);
}

export function Layout() {
  const { usuario, cervejaria, logout, isDono, canPermission } = useAuth();
  const location = useLocation();
  const [accountOpen, setAccountOpen] = useState(false);
  const logoSrc = logoAssetUrl(cervejaria);
  const [logoError, setLogoError] = useState(false);

  useEffect(() => {
    setLogoError(false);
  }, [logoSrc]);

  const { contexto: operacao, isLoading: operacaoLoading } = useOperacaoContexto();
  const inOperacao = location.pathname.startsWith('/operacao');
  const onOperacaoComandasPage = location.pathname === '/operacao/comandas';
  const pontoVendaQrParam = new URLSearchParams(location.search).get('pontoVendaId');
  const pontoVendaQrId = operacao.pontosVenda.some((ponto) => ponto.id === pontoVendaQrParam)
    ? pontoVendaQrParam!
    : operacao.pontosVenda[0]?.id;
  const caixaRankingQuery = useQuery({
    queryKey: ['operacao-caixa', pontoVendaQrId],
    queryFn: () => api.get<CaixaResposta>(`/api/operacao/caixa?pontoVendaId=${encodeURIComponent(pontoVendaQrId!)}`),
    enabled: onOperacaoComandasPage && Boolean(pontoVendaQrId && operacao.tapsEnabled && canPermission('command.read')),
    staleTime: 0,
  });
  const rankingEntryParams = new URLSearchParams({ pontoVendaId: pontoVendaQrId ?? '' });
  const caixaRankingSession = caixaRankingQuery.data?.sessao;
  if (caixaRankingSession?.status === 'ABERTO') {
    rankingEntryParams.set('sessaoCaixaId', caixaRankingSession.id);
    rankingEntryParams.set('dia', caixaRankingSession.ocorrencia?.data ?? caixaRankingSession.diaOperacional);
    if (caixaRankingSession.ocorrenciaId) rankingEntryParams.set('ocorrenciaId', caixaRankingSession.ocorrenciaId);
  }

  const navItemsComandasOperacao = CAIXA_NAV_ITEMS.filter((item) => item.path === '/operacao/comandas'
    && (isDono || usuario?.permissoesOperacao === undefined || usuario.permissoesOperacao.includes('command.read')));
  const navItemsCervejaria = getCervejariaNavItems({ isDono, permissoesOperacao: usuario?.permissoesOperacao, operationMode: operacao.operationMode });
  const navItemsComplementares = operacao.ativo
    ? getComplementaryNavItems({ temCozinha: operacao.temCozinha, temBar: operacao.temBar, controlaEstoque: operacao.controlaEstoque, isDono, permissoesOperacao: usuario?.permissoesOperacao })
    : [];
  const clientesIndex = navItemsCervejaria.findIndex((item) => item.path === '/clientes');
  const navItemsCervejariaOrdenados =
    clientesIndex >= 0
      ? [
          ...navItemsCervejaria.slice(0, clientesIndex + 1),
          ...navItemsComplementares,
          ...navItemsCervejaria.slice(clientesIndex + 1),
        ]
      : [...navItemsCervejaria, ...navItemsComplementares];

  const navItemsOperacaoModo = getOperationalModeNavItems({ ...operacao, isDono, permissoesOperacao: usuario?.permissoesOperacao });
  const navItemsOperacaoUnificados = getOperacaoNavItems({
    temCozinha: operacao.temCozinha,
    temBar: operacao.temBar,
    temAgenda: operacao.temAgenda,
    controlaEstoque: operacao.controlaEstoque,
    isDono,
    permissoesOperacao: usuario?.permissoesOperacao,
    operationMode: operacao.operationMode,
  });
  const catalogoNavItem = navItemsOperacaoModo.find((item) => item.path === '/operacao/catalogo');
  const navItemsCervejariaComCatalogo = catalogoNavItem
    ? [
        ...navItemsCervejariaOrdenados.slice(0, navItemsCervejariaOrdenados.findIndex((item) => item.path === '/clientes') + 1),
        catalogoNavItem,
        ...navItemsCervejariaOrdenados.slice(navItemsCervejariaOrdenados.findIndex((item) => item.path === '/clientes') + 1),
      ]
    : navItemsCervejariaOrdenados;
  const navItemsOperacaoModoSemCatalogo = navItemsOperacaoModo.filter((item) => item.path !== '/operacao/catalogo');
  // Keep one operational menu while moving between operation and brewery pages
  // such as Clientes. Previously each route built a different list and order.
  const navItems = operacao.ativo
    ? navItemsOperacaoUnificados
    : inOperacao
    ? operacaoLoading
      ? navItemsComandasOperacao
      : operacao.operationMode === 'EVENTO'
        ? navItemsCervejariaComCatalogo
        : navItemsComandasOperacao
    : operacao.operationMode === 'CAIXA'
      ? [...navItemsOperacaoModoSemCatalogo, ...navItemsCervejariaComCatalogo]
      : [...navItemsCervejariaComCatalogo, ...navItemsOperacaoModoSemCatalogo];
  const { alertEnabled, alertNeedsUnlock, pushStatus, togglePedidoAlert } = usePedidoAlertSound();
  // Mantém o socket do badge Servir ativo em qualquer tela do shell (não só Comandas).
  useAtendimentoBalcao();
  return (
    <div className="min-h-screen flex flex-col pb-nav bg-canvas">
      <ConnectionStatus />

      <header className="app-shell-header safe-area-pt">
        <div className="w-full max-w-6xl mx-auto px-4 py-2 space-y-2">
          <div className="flex items-center justify-between gap-3 min-h-10">
            <div className="flex items-center gap-2.5 min-w-0 flex-1">
              {logoSrc && !logoError ? (
                <img
                  src={logoSrc}
                  alt={cervejaria?.nome ?? 'Logo da cervejaria'}
                  data-brewery-branding
                  className="h-8 w-8 rounded-lg object-contain bg-surface-lighter border border-line shrink-0"
                  onError={() => setLogoError(true)}
                />
              ) : (
                <div className="h-8 w-8 rounded-lg bg-brand-50 border border-brand-100 flex items-center justify-center text-sm shrink-0">
                  🍺
                </div>
              )}
              <p className="text-base font-bold text-ink truncate leading-tight">{cervejaria?.nome}</p>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              {onOperacaoComandasPage && pontoVendaQrId && <PdvPortalQrButton pontoVendaId={pontoVendaQrId} iconOnly className="icon-btn-ghost" />}
              {onOperacaoComandasPage && pontoVendaQrId && (
                <OperacaoMontagemChopeHeaderButton pontoVendaId={pontoVendaQrId} />
              )}
              {onOperacaoComandasPage && pontoVendaQrId && operacao.tapsEnabled && canPermission('command.read') && (
                <Link
                  to={`/operacao/ranking/tv?${rankingEntryParams.toString()}`}
                  title="Ranking de chope"
                  aria-label="Ranking de chope"
                  className="icon-btn-ghost h-11 w-11 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 focus-visible:ring-offset-2"
                >
                  <IconTrophy className="h-6 w-6" />
                </Link>
              )}
              {usuario && <UserAvatarButton nome={usuario.nome} onClick={() => setAccountOpen(true)} />}
            </div>
          </div>
        </div>
      </header>

      <main className="flex-1 w-full max-w-6xl mx-auto px-4 py-3 sm:px-6 sm:py-5">
        <Outlet />
      </main>

      <nav
        aria-label="Navegação principal"
        className="app-bottom-nav safe-area-pb"
        style={{ height: 'calc(var(--bottom-nav-height) + env(safe-area-inset-bottom))' }}
      >
        <div className="flex items-stretch justify-around w-full max-w-6xl mx-auto h-[var(--bottom-nav-height)] px-1">
          {navItems.map((item) => {
            const active =
              inOperacao && (operacaoLoading || operacao.ativo)
                ? isOperacaoNavActive(item.path, location.pathname, item.exact)
                : isNavActive(item.path, location.pathname, item.exact);
            const { Icon } = item;
            return (
              <Link
                key={item.path}
                to={item.path}
                className={`flex flex-1 flex-col items-center justify-center gap-1 min-w-0 py-1.5 transition-colors ${
                  active ? 'text-brand-600' : 'text-ink-faint'
                }`}
              >
                <Icon className="w-6 h-6" strokeWidth={active ? 2 : 1.75} />
                <span className="text-[11px] font-semibold leading-none">{item.shortLabel}</span>
              </Link>
            );
          })}
        </div>
      </nav>

      {usuario && (
        <AccountMenu
          open={accountOpen}
          onClose={() => setAccountOpen(false)}
          usuario={usuario}
          cervejaria={cervejaria}
          onLogout={logout}
          alertEnabled={alertEnabled}
          alertNeedsUnlock={alertNeedsUnlock}
          pushStatus={pushStatus}
          onTogglePedidoAlert={togglePedidoAlert}
        />
      )}
    </div>
  );
}
