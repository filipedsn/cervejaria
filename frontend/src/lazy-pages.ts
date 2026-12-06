import { lazyPage } from './lib/lazy-page';

/**
 * TAP-224: telas carregadas sob demanda (cada uma vira um chunk próprio).
 * O fluxo do PDV — login, comandas, comanda, venda avulsa, contas pendentes,
 * cozinha, bar e caixa — continua importado de forma estática no App.tsx, para
 * o tablet do balcão abrir sem esperar rede. O service worker faz precache de
 * todos os chunks, então as telas daqui também abrem offline depois da 1ª visita.
 */

// Admin da plataforma
export const AdminCervejariasPage = lazyPage(() => import('./pages/AdminCervejariasPage').then((m) => m.AdminCervejariasPage));
export const AdminConfiguracoesPage = lazyPage(() => import('./pages/AdminConfiguracoesPage').then((m) => m.AdminConfiguracoesPage));

// Gestão do dono no PDV
export const OperacaoCatalogoPage = lazyPage(() => import('./pages/operacao/OperacaoCatalogoPage').then((m) => m.OperacaoCatalogoPage));
export const OperacaoAgendaPage = lazyPage(() => import('./pages/operacao/OperacaoAgendaPage').then((m) => m.OperacaoAgendaPage));
export const OperacaoEstoquePage = lazyPage(() => import('./pages/operacao/OperacaoEstoquePage').then((m) => m.OperacaoEstoquePage));
export const OperacaoDashboardPage = lazyPage(() => import('./pages/operacao/OperacaoDashboardPage').then((m) => m.OperacaoDashboardPage));
export const OperacaoTurnoResumoPage = lazyPage(() => import('./pages/operacao/OperacaoTurnoResumoPage').then((m) => m.OperacaoTurnoResumoPage));
export const OperacaoConfiguracoesPage = lazyPage(() => import('./pages/operacao/OperacaoConfiguracoesPage').then((m) => m.OperacaoConfiguracoesPage));

// TVs (aparelho próprio; o precache do SW deixa a tela disponível offline)
export const OperacaoCozinhaTvPage = lazyPage(() => import('./pages/operacao/OperacaoCozinhaTvPage').then((m) => m.OperacaoCozinhaTvPage));
export const OperacaoCozinhaTvDemoPage = lazyPage(() => import('./pages/operacao/OperacaoCozinhaTvDemoPage').then((m) => m.OperacaoCozinhaTvDemoPage));

// Ranking
export const RankingPage = lazyPage(() => import('./pages/RankingPage').then((m) => m.RankingPage));
export const RankingPdvPage = lazyPage(() => import('./pages/RankingPdvPage').then((m) => m.RankingPdvPage));
export const RankingPeriodoPage = lazyPage(() => import('./pages/RankingPeriodoPage').then((m) => m.RankingPeriodoPage));
export const RankingSeriePage = lazyPage(() => import('./pages/RankingSeriePage').then((m) => m.RankingSeriePage));
export const RankingFullscreenPage = lazyPage(() => import('./pages/RankingFullscreenPage').then((m) => m.RankingFullscreenPage));
export const RankingSerieFullscreenPage = lazyPage(() => import('./pages/RankingSerieFullscreenPage').then((m) => m.RankingSerieFullscreenPage));
export const RankingPeriodoFullscreenPage = lazyPage(() => import('./pages/RankingPeriodoFullscreenPage').then((m) => m.RankingPeriodoFullscreenPage));

// Dashboards, relatórios e configurações (gráficos e manual em markdown)
export const DashboardPage = lazyPage(() => import('./pages/DashboardPage').then((m) => m.DashboardPage));
export const ResumoExecutivoPage = lazyPage(() => import('./pages/ResumoExecutivoPage').then((m) => m.ResumoExecutivoPage));
export const ConfiguracoesPage = lazyPage(() => import('./pages/ConfiguracoesPage').then((m) => m.ConfiguracoesPage));

// Clientes
export const ClientesPage = lazyPage(() => import('./pages/ClientesPage').then((m) => m.ClientesPage));
export const NovoClientePage = lazyPage(() => import('./pages/NovoClientePage').then((m) => m.NovoClientePage));
export const ClienteDetailPage = lazyPage(() => import('./pages/ClienteDetailPage').then((m) => m.ClienteDetailPage));

// Portal público do cliente (celular do cliente, não o tablet do balcão)
export const CadastroLinkDescontinuadoPage = lazyPage(() => import('./pages/CadastroLinkDescontinuadoPage').then((m) => m.CadastroLinkDescontinuadoPage));
export const PortalEventoRedirectPage = lazyPage(() => import('./pages/PortalEventoRedirectPage').then((m) => m.PortalEventoRedirectPage));
export const PortalPdvPage = lazyPage(() => import('./pages/PortalPdvPage').then((m) => m.PortalPdvPage));
