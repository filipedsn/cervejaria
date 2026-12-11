import { lazy, type ComponentType, type LazyExoticComponent } from 'react';

/**
 * TAP-224: telas fora do fluxo do PDV carregam sob demanda.
 *
 * Depois de uma publicação, uma aba aberta com o código antigo pode pedir um
 * pedaço (chunk) que não existe mais no servidor. Nesse caso a navegação já
 * está acontecendo — é um momento seguro para recarregar e pegar a versão nova.
 * Recarrega no máximo uma vez a cada janela, para não entrar em laço quando o
 * problema é outro (offline sem cache, servidor fora).
 */
export const CHUNK_RELOAD_STORAGE_KEY = 'qt-chunk-reload-at';
export const CHUNK_RELOAD_WINDOW_MS = 30_000;

export function shouldReloadAfterChunkError(lastReloadAt: number | null, now: number): boolean {
  if (lastReloadAt === null || !Number.isFinite(lastReloadAt)) return true;
  return now - lastReloadAt > CHUNK_RELOAD_WINDOW_MS;
}

function readLastReloadAt(): number | null {
  try {
    const raw = window.sessionStorage.getItem(CHUNK_RELOAD_STORAGE_KEY);
    return raw === null ? null : Number(raw);
  } catch {
    return null;
  }
}

function reloadForStaleChunk(): boolean {
  if (typeof window === 'undefined') return false;
  const now = Date.now();
  if (!shouldReloadAfterChunkError(readLastReloadAt(), now)) return false;
  try {
    window.sessionStorage.setItem(CHUNK_RELOAD_STORAGE_KEY, String(now));
  } catch {
    // Sem sessionStorage não há como evitar laço: deixa o erro aparecer.
    return false;
  }
  window.location.reload();
  return true;
}

/** `lazyPage(() => import('./pages/X').then((m) => m.X))` — export nomeado, com props tipadas. */
export function lazyPage<P extends object>(load: () => Promise<ComponentType<P>>): LazyExoticComponent<ComponentType<P>> {
  return lazy(async () => {
    try {
      return { default: await load() };
    } catch (error) {
      // Mantém o Suspense no "Carregando..." enquanto a página recarrega.
      if (reloadForStaleChunk()) return new Promise<never>(() => {});
      throw error;
    }
  });
}
