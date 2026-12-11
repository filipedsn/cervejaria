/**
 * TAP-218 — telas históricas do modelo por evento que passam a abrir a tela
 * canônica do PDV único.
 *
 * Só entram aqui as telas cuja conciliação bateu (ver
 * docs/evidence/TAP-218-conciliacao-2026-12-06.md). O TAP-219 apagou as páginas
 * antigas que ficaram atrás destes redirecionamentos; só a TV em modo
 * demonstração continua na tela antiga.
 *
 * A migração PDV manteve os ids: a série (Evento recorrente) virou a agenda com
 * o mesmo id e cada evento virou a ocorrência com o mesmo id.
 */

/** Telas antigas sem redirecionamento: a tela canônica não tem os números delas. */
export const HISTORICO_SEM_REDIRECIONAMENTO = [
  '/eventos/:eventoId/resumo',
  '/ranking/periodo/:eventoId',
  '/ranking/tv/periodo/:eventoId',
] as const;

const PERIODO_DASHBOARD = ['modo', 'ano', 'mes', 'de', 'ate'] as const;

function query(params: URLSearchParams): string {
  const texto = params.toString();
  return texto ? `?${texto}` : '';
}

function isDemo(search: URLSearchParams): boolean {
  const demo = Number.parseInt(search.get('demo') ?? '', 10);
  return Number.isFinite(demo) && demo > 0;
}

/** `/dashboard` → `/operacao/dashboard`, levando o mês ou o período escolhido. */
export function dashboardHistoricoTarget(search: string): string {
  const atual = new URLSearchParams(search);
  const destino = new URLSearchParams();
  for (const chave of PERIODO_DASHBOARD) {
    const valor = atual.get(chave);
    if (valor) destino.set(chave, valor);
  }
  return `/operacao/dashboard${query(destino)}`;
}

/** Ranking por série (página ou TV) → ranking canônico da agenda de mesmo id. */
export function rankingSerieHistoricoTarget(serieId: string, search: string): string | null {
  const atual = new URLSearchParams(search);
  if (isDemo(atual)) return null;
  // A tela antiga abre no mensal quando o escopo não vem; a canônica só tem o mês atual e o geral.
  const escopo = atual.get('escopo') === 'geral' ? 'geral' : 'mensal';
  return `/operacao/ranking/tv${query(new URLSearchParams({ agendaId: serieId, escopo }))}`;
}

/** TV antiga do ranking de um evento → ranking canônico da ocorrência de mesmo id. */
export function rankingEventoTvHistoricoTarget(eventoId: string, search: string): string | null {
  if (isDemo(new URLSearchParams(search))) return null;
  return `/operacao/ranking/tv${query(new URLSearchParams({ ocorrenciaId: eventoId, escopo: 'dia' }))}`;
}

function segmento(valor: string | undefined): string | null {
  if (!valor) return null;
  try {
    return decodeURIComponent(valor);
  } catch {
    return null;
  }
}

/**
 * Destino canônico de uma tela histórica, ou `null` quando ela não redireciona
 * (tela fora do mapa, modo demonstração da TV ou lacuna da conciliação).
 */
export function historicoRedirectTarget(pathname: string, search = ''): string | null {
  const path = pathname.replace(/\/+$/, '') || '/';
  if (path === '/dashboard') return dashboardHistoricoTarget(search);

  const serie = /^\/ranking(?:\/tv)?\/serie\/([^/]+)$/.exec(path);
  if (serie) {
    const id = segmento(serie[1]);
    return id ? rankingSerieHistoricoTarget(id, search) : null;
  }

  const tvEvento = /^\/ranking\/tv\/([^/]+)$/.exec(path);
  if (tvEvento && tvEvento[1] !== 'periodo' && tvEvento[1] !== 'serie') {
    const id = segmento(tvEvento[1]);
    return id ? rankingEventoTvHistoricoTarget(id, search) : null;
  }

  // TAP-219: a página antiga do ranking de um evento saiu; ela mostrava o mesmo ranking da TV.
  const paginaEvento = /^\/ranking\/([^/]+)$/.exec(path);
  if (paginaEvento && paginaEvento[1] !== 'tv' && paginaEvento[1] !== 'periodo' && paginaEvento[1] !== 'serie') {
    const id = segmento(paginaEvento[1]);
    return id ? rankingEventoTvHistoricoTarget(id, search) : null;
  }

  return null;
}
