import { Navigate, useParams } from 'react-router-dom';

/** Abas antigas de /configuracoes que viraram a aba do PDV em /operacao/configuracoes. */
const ABAS_DO_PDV = new Set(['trailers', 'carretos', 'clientes', 'pdv', 'operacao']);

/**
 * TAP-219: a configuração LEGACY (`/configuracoes/:tab`) saiu do app. O endereço
 * antigo, ainda usado por favoritos e pelo onboarding, abre a aba equivalente da
 * configuração canônica.
 */
export function ConfiguracoesLegadoRedirect() {
  const { tab } = useParams<{ tab: string }>();
  if (tab === 'catalogo' || tab === 'cardapios') return <Navigate to="/operacao/catalogo" replace />;
  const destino = ABAS_DO_PDV.has(tab ?? '') ? 'pdv' : tab || 'equipe';
  return <Navigate to={`/operacao/configuracoes/${destino}`} replace />;
}
