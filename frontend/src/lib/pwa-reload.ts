/**
 * TAP-225: quando um service worker novo assume (publicação nova), o app não
 * recarrega no meio de uma venda. A recarga espera um momento seguro: a próxima
 * navegação, o app ir para segundo plano ou o clique em "Atualizar agora".
 *
 * Este módulo não toca no DOM ao ser importado: as funções puras são testadas
 * em node e as que usam `window`/`document` só rodam quando chamadas.
 */

export type EstadoRecarga = {
  /** Telas de venda, comanda e cobrança com algo ainda não salvo (carrinho, pagamento). */
  trabalhosEmAndamento: number;
  /** Algum diálogo modal aberto (item, pagamento, cancelamento, edição). */
  modalAberto: boolean;
  /** Campo de texto com foco e com algo digitado. */
  campoEmEdicao: boolean;
};

export function podeRecarregarAgora(estado: EstadoRecarga): boolean {
  return estado.trabalhosEmAndamento <= 0 && !estado.modalAberto && !estado.campoEmEdicao;
}

type ElementoFocado = { tagName: string; type?: string; value?: string; isContentEditable?: boolean } | null;
type DocumentoLeitura = {
  querySelector: (selector: string) => unknown;
  activeElement: unknown;
};

export const SELETOR_MODAL_ABERTO = '[role="dialog"][aria-modal="true"], [role="dialog"][aria-modal=""], dialog[open]';

const TIPOS_SEM_TEXTO = new Set(['button', 'submit', 'reset', 'checkbox', 'radio', 'range', 'color', 'file', 'image', 'hidden']);

export function campoComTextoFocado(elemento: ElementoFocado): boolean {
  if (!elemento) return false;
  if (elemento.isContentEditable) return true;
  const tag = elemento.tagName.toUpperCase();
  if (tag === 'TEXTAREA') return Boolean(elemento.value);
  if (tag !== 'INPUT') return false;
  if (TIPOS_SEM_TEXTO.has((elemento.type ?? 'text').toLowerCase())) return false;
  // Busca com foco automático e vazia não segura a atualização.
  return Boolean(elemento.value);
}

export function lerEstadoDaTela(doc: DocumentoLeitura, trabalhosEmAndamento: number): EstadoRecarga {
  return {
    trabalhosEmAndamento,
    modalAberto: Boolean(doc.querySelector(SELETOR_MODAL_ABERTO)),
    campoEmEdicao: campoComTextoFocado(doc.activeElement as ElementoFocado),
  };
}

// ---- Registro global: trabalho em andamento e atualização pendente ----

let trabalhosEmAndamento = 0;
let atualizacaoPendente = false;
const ouvintes = new Set<() => void>();

function avisar() {
  for (const ouvinte of ouvintes) ouvinte();
}

/** Marca trabalho em andamento; devolve a função que desmarca (idempotente). */
export function registrarTrabalhoEmAndamento(): () => void {
  trabalhosEmAndamento += 1;
  let liberado = false;
  return () => {
    if (liberado) return;
    liberado = true;
    trabalhosEmAndamento = Math.max(0, trabalhosEmAndamento - 1);
  };
}

export function contarTrabalhosEmAndamento(): number {
  return trabalhosEmAndamento;
}

export function marcarAtualizacaoPendente(): void {
  if (atualizacaoPendente) return;
  atualizacaoPendente = true;
  avisar();
}

export function haAtualizacaoPendente(): boolean {
  return atualizacaoPendente;
}

export function ouvirAtualizacaoPendente(ouvinte: () => void): () => void {
  ouvintes.add(ouvinte);
  return () => ouvintes.delete(ouvinte);
}

export function estadoAtualDaTela(): EstadoRecarga {
  return lerEstadoDaTela(document, trabalhosEmAndamento);
}

/** Recarrega se há versão nova esperando e a tela está num momento seguro. */
export function recarregarSeSeguro(): boolean {
  if (!atualizacaoPendente) return false;
  if (!podeRecarregarAgora(estadoAtualDaTela())) return false;
  window.location.reload();
  return true;
}
