/** Chave do evento do modelo antigo guardado no aparelho. */
export const EVENTO_STORAGE_KEY = 'eventoAtivo';

export type EventoStorageContexto = {
  /** Há contexto da operação carregado (mesmo que a última atualização tenha falhado). */
  hasContexto: boolean;
  operationMode: 'CAIXA' | 'EVENTO' | null;
  operationalSettingsSource?: 'LEGACY' | 'CANONICAL_PDV';
};

/**
 * Modo PDV: a empresa opera pelo ponto de venda (configuração canônica ou modo
 * caixa). Nele o evento do modelo antigo não existe: não se lê, não se guarda e
 * não se consultam os pedidos dele.
 */
export function isModoPdv({ hasContexto, operationMode, operationalSettingsSource }: EventoStorageContexto): boolean {
  return hasContexto && (operationalSettingsSource === 'CANONICAL_PDV' || operationMode === 'CAIXA');
}

/** O fluxo de eventos do modelo antigo só roda com contexto conhecido, legado e fora do modo PDV. */
export function isFluxoEventoLegado(contexto: EventoStorageContexto): boolean {
  return contexto.hasContexto && contexto.operationalSettingsSource === 'LEGACY' && !isModoPdv(contexto);
}

type StorageLike = Pick<Storage, 'getItem' | 'removeItem'>;

/** Apaga um `eventoAtivo` velho quando a empresa está no modo PDV. Devolve se apagou. */
export function limparEventoLegadoNoModoPdv(storage: StorageLike, contexto: EventoStorageContexto): boolean {
  if (!isModoPdv(contexto)) return false;
  if (storage.getItem(EVENTO_STORAGE_KEY) === null) return false;
  storage.removeItem(EVENTO_STORAGE_KEY);
  return true;
}
