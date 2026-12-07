import { playAlertaAgora } from './pedido-alert';

const PREF_KEY = 'quiver:balcao-alerta';
const PENDING_KEY = 'quiver:balcao-pendentes';

export type AtendimentoBalcaoEvento = {
  comandaId: string;
  pedidoIds: string[];
  clienteNome: string | null;
  comandaNumero: number | null;
  comandaIdentificador: string | null;
  itens: Array<{
    nome: string;
    quantidade: number;
    volumeMl: number | null;
  }>;
  /** Quando esta aba recebeu o aviso (ms); serve para não apagar um aviso mais novo que os dados. */
  registradoEm?: number;
};

const listeners = new Set<() => void>();
const avisados = new Set<string>();

function notify() {
  for (const listener of listeners) listener();
}

function lerPendentes(): Record<string, AtendimentoBalcaoEvento> {
  if (typeof sessionStorage === 'undefined') return {};
  try {
    const raw = sessionStorage.getItem(PENDING_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, AtendimentoBalcaoEvento>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function gravarPendentes(map: Record<string, AtendimentoBalcaoEvento>) {
  if (typeof sessionStorage === 'undefined') return;
  sessionStorage.setItem(PENDING_KEY, JSON.stringify(map));
  notify();
}

/** Preferência opt-out: som ligado por padrão no balcão. */
export function isBalcaoAlertaEnabled(): boolean {
  if (typeof localStorage === 'undefined') return true;
  return localStorage.getItem(PREF_KEY) !== '0';
}

export function setBalcaoAlertaEnabled(enabled: boolean): void {
  if (typeof localStorage === 'undefined') return;
  if (enabled) localStorage.removeItem(PREF_KEY);
  else localStorage.setItem(PREF_KEY, '0');
}

export function listAtendimentosBalcaoPendentes(): AtendimentoBalcaoEvento[] {
  return Object.values(lerPendentes());
}

export function getAtendimentoBalcaoPendente(comandaId: string): AtendimentoBalcaoEvento | null {
  return lerPendentes()[comandaId] ?? null;
}

export function temAtendimentoBalcaoPendente(comandaId: string): boolean {
  return Boolean(lerPendentes()[comandaId]);
}

export function subscribeAtendimentoBalcao(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function chavePedidos(pedidoIds: string[]): string {
  return [...pedidoIds].sort().join(',');
}

/** Registra pedido do portal e toca alerta uma vez por conjunto de pedidos. */
export function registrarAtendimentoBalcao(evento: AtendimentoBalcaoEvento): void {
  if (!evento.comandaId || !Array.isArray(evento.pedidoIds) || evento.pedidoIds.length === 0) return;
  if (!Array.isArray(evento.itens) || evento.itens.length === 0) return;

  const pendentes = lerPendentes();
  const anterior = pendentes[evento.comandaId];
  const pedidoIds = [...new Set([...(anterior?.pedidoIds ?? []), ...evento.pedidoIds])];
  const itens = [...(anterior?.itens ?? []), ...evento.itens];
  pendentes[evento.comandaId] = {
    ...evento,
    pedidoIds,
    itens,
    registradoEm: Date.now(),
  };
  gravarPendentes(pendentes);

  const chave = chavePedidos(evento.pedidoIds);
  if (avisados.has(chave)) return;
  avisados.add(chave);
  if (isBalcaoAlertaEnabled()) {
    void playAlertaAgora();
  }
}

export function limparAtendimentoBalcao(comandaId: string): void {
  const pendentes = lerPendentes();
  if (!pendentes[comandaId]) return;
  delete pendentes[comandaId];
  gravarPendentes(pendentes);
}

/**
 * Apaga avisos de comandas que, pelos dados do servidor, já não têm nada a servir
 * (servido em outro aparelho, cancelado ou comanda fechada). Só apaga aviso recebido
 * antes desses dados, para não perder um pedido que chegou depois da consulta.
 */
export function limparAtendimentosJaServidos(comandaPendente: (comandaId: string) => boolean | undefined, dadosDe: number): void {
  const pendentes = lerPendentes();
  let mudou = false;
  for (const [comandaId, evento] of Object.entries(pendentes)) {
    if ((evento.registradoEm ?? 0) >= dadosDe) continue;
    if (comandaPendente(comandaId) !== false) continue;
    delete pendentes[comandaId];
    mudou = true;
  }
  if (mudou) gravarPendentes(pendentes);
}

export function resumoItensBalcao(itens: AtendimentoBalcaoEvento['itens']): string {
  return itens
    .map((item) => {
      const volume = item.volumeMl && item.volumeMl > 1 ? ` ${item.volumeMl} ml` : '';
      return `${item.quantidade}× ${item.nome}${volume}`;
    })
    .join(', ');
}

const STATUS_PEDIDO_A_SERVIR = new Set(['RECEBIDO', 'EM_PREPARO', 'PRONTO']);

type PedidoParaServir = {
  id: string;
  status: string;
  origem?: 'PORTAL' | 'EQUIPE';
  itens: Array<{
    nome: string;
    quantidade: number;
    volumeMl?: number | null;
    exigePreparo: boolean;
    balcaoAtendidoEm?: string | null;
    canceladoEm?: string | null;
    cancelamentoPendenteEm?: string | null;
  }>;
};

/**
 * Pedidos do portal com item de balcão (sem preparo) ainda não servido, lidos dos
 * dados da comanda. Não depende de a tela estar aberta quando o pedido chegou.
 */
export function atendimentoBalcaoDaComanda(
  comanda: { id: string; status: string; pedidos: PedidoParaServir[] },
): { pedidoIds: string[]; itens: AtendimentoBalcaoEvento['itens'] } | null {
  if (comanda.status !== 'ABERTA') return null;
  const pedidoIds: string[] = [];
  const itens: AtendimentoBalcaoEvento['itens'] = [];
  for (const pedido of comanda.pedidos) {
    if (pedido.origem !== 'PORTAL' || !STATUS_PEDIDO_A_SERVIR.has(pedido.status)) continue;
    const aServir = pedido.itens.filter(
      (item) => !item.exigePreparo && !item.balcaoAtendidoEm && !item.canceladoEm && !item.cancelamentoPendenteEm,
    );
    if (aServir.length === 0) continue;
    pedidoIds.push(pedido.id);
    for (const item of aServir) itens.push({ nome: item.nome, quantidade: item.quantidade, volumeMl: item.volumeMl ?? null });
  }
  return pedidoIds.length > 0 ? { pedidoIds, itens } : null;
}
