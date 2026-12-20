/** Tempo em que uma pergunta recém-aberta ignora toques: evita que um toque duplo já responda por ela. */
export const ESPERA_TOQUE_MS = 400;

/**
 * Desliga o toque no conteúdo (não no cartão, para o toque não cair no que está atrás).
 * O teclado continua valendo. Devolve a função que libera antes do tempo.
 */
export function segurarToques(cartao: HTMLElement | null): () => void {
  const partes = [...(cartao?.children ?? [])] as HTMLElement[];
  const liberar = () => partes.forEach((parte) => { parte.style.pointerEvents = ''; });
  partes.forEach((parte) => { parte.style.pointerEvents = 'none'; });
  const espera = window.setTimeout(liberar, ESPERA_TOQUE_MS);
  return () => { window.clearTimeout(espera); liberar(); };
}
