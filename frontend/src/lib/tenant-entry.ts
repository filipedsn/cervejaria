export const OPERACAO_NO_ACCESS_PATH = '/operacao/sem-acesso';

export type OperacaoEntryAccess = {
  can: (permission: string) => boolean;
  kitchenEnabled: boolean;
  /** Ausente = Bar desligado. */
  barEnabled?: boolean;
  inventoryEnabled: boolean;
};

/** First operational screen the user can actually use, in the order of daily work. */
export function getOperacaoEntryPath({ can, kitchenEnabled, barEnabled = false, inventoryEnabled }: OperacaoEntryAccess): string {
  if (can('command.read')) return '/operacao/comandas';
  if (kitchenEnabled && can('kitchen.read')) return '/operacao/cozinha';
  if (barEnabled && can('bar.read')) return '/operacao/bar';
  if (can('cash.open') || can('cash.values.read')) return '/operacao/caixa';
  if (inventoryEnabled && can('inventory.read')) return '/operacao/estoque';
  return OPERACAO_NO_ACCESS_PATH;
}

export function getTenantCashEntryPath(
  operationMode: 'CAIXA' | 'EVENTO' | null,
  activePointOfSaleCount: number,
  access: OperacaoEntryAccess,
): string | null {
  if (operationMode !== 'CAIXA') return null;
  return activePointOfSaleCount > 0 ? getOperacaoEntryPath(access) : '/operacao/caixa';
}

export type TenantEntryInput = {
  /** A consulta de `/api/operacao/contexto` falhou e não há contexto conhecido. */
  contextoIndisponivel: boolean;
  cashEntryPath: string | null;
  needsTrailerSelection: boolean;
  eventoStatus?: string | null;
};

export type TenantEntryDecision =
  | { kind: 'contexto-indisponivel' }
  | { kind: 'redirect'; to: string };

/**
 * Para onde vai quem abre o app. Erro ao carregar a operação nunca cai nas
 * telas do modelo antigo (`/eventos`, `/comandas`): lá toda escrita é bloqueada.
 */
export function getTenantEntryDecision({
  contextoIndisponivel,
  cashEntryPath,
  needsTrailerSelection,
  eventoStatus,
}: TenantEntryInput): TenantEntryDecision {
  if (contextoIndisponivel) return { kind: 'contexto-indisponivel' };
  if (cashEntryPath) return { kind: 'redirect', to: cashEntryPath };
  if (needsTrailerSelection) return { kind: 'redirect', to: '/trailer' };
  if (eventoStatus === 'ABERTO') return { kind: 'redirect', to: '/comandas' };
  return { kind: 'redirect', to: '/eventos' };
}

/** Título da tela de erro do contexto: sem rede é diferente de erro da API. */
export function contextoIndisponivelTitulo(online: boolean): string {
  return online ? 'Não foi possível carregar a operação' : 'Sem conexão com o sistema';
}
