import { addActionEntity, addActionFact, setActionLabel, type ActionScope } from './action-scope.js';

/**
 * TAP-209 — cancelamentos na trilha funcional: frase de negócio e campos
 * filtráveis (`app.cancelamento.*`). Só observa: chamado depois que a mudança
 * foi confirmada no banco, não altera regra nem pede nada a mais ao operador.
 * O motivo fica visível por decisão de produto (2026-12-03).
 */

export type TipoCancelamento =
  | 'imediato' // item sem preparo pendente: sai da comanda na hora
  | 'pendente' // item com preparo: aguarda a estação confirmar
  | 'entregue' // item já entregue: motivo + tratamento de estoque
  | 'confirmado' // estação confirmou o cancelamento do item
  | 'pedido_solicitado' // pedido inteiro marcado para cancelar
  | 'pedido_confirmado' // estação confirmou o cancelamento do pedido inteiro
  | 'comanda' // comanda inteira cancelada
  | 'recusa_portal' // pedido do portal recusado
  | 'cancelado_pelo_cliente'; // cliente cancelou no portal do evento

export type TratamentoEstoque = 'ERRO_LANCAMENTO' | 'PREPARADO_ENTREGUE_OU_PERDIDO';

const TRATAMENTO: Record<TratamentoEstoque, string> = {
  ERRO_LANCAMENTO: 'erro de lançamento (volta ao estoque)',
  PREPARADO_ENTREGUE_OU_PERDIDO: 'preparado, entregue ou perdido (não volta ao estoque)',
};

const ESTACAO: Record<string, { nome: string; local: string }> = {
  COZINHA: { nome: 'Cozinha', local: 'da cozinha' },
  BAR: { nome: 'Bar', local: 'do bar' },
};

export type CancelamentoItem = {
  tipo: Extract<TipoCancelamento, 'imediato' | 'pendente' | 'entregue' | 'confirmado'>;
  itemId: string;
  produtoId?: string | null;
  pedidoId?: string | null;
  nome?: string | null;
  quantidade: number;
  comandaNumero?: number | null;
  pedidoNumero?: number | null;
  estacao?: string | null;
  motivo?: string | null;
  tratamentoEstoque?: TratamentoEstoque | null;
  estoqueEstornado?: boolean;
  valorRetirado?: number;
  /** Mesmo pedido de cancelamento repetido (idempotência): nada mudou de novo. */
  repetido?: boolean;
  /** O pedido ficou sem itens ativos e foi cancelado junto. */
  pedidoCancelado?: boolean;
};

const daComanda = (numero?: number | null) => (numero != null ? ` da comanda nº ${numero}` : ' da comanda');
const reais = (v: number) => `R$ ${v.toFixed(2).replace('.', ',')}`;

export function fraseCancelamentoItem(c: CancelamentoItem): string {
  const item = `${c.quantidade}× ${c.nome || 'item'}`;
  const estacao = ESTACAO[c.estacao ?? ''];
  switch (c.tipo) {
    case 'imediato':
      return `Cancelado ${item}${daComanda(c.comandaNumero)}`;
    case 'pendente':
      return `Solicitado cancelamento de ${item}${daComanda(c.comandaNumero)}; aguardando confirmação ${estacao?.local ?? 'da estação'}`;
    case 'confirmado':
      return `${estacao?.nome ?? 'Estação'} confirmou o cancelamento de ${item}${daComanda(c.comandaNumero)}`;
    case 'entregue': {
      const partes = [`Cancelado ${item} já entregue${daComanda(c.comandaNumero)}`];
      if (c.valorRetirado !== undefined) partes[0] += ` (${reais(c.valorRetirado)} retirados)`;
      if (c.motivo?.trim()) partes.push(`motivo: ${c.motivo.trim()}`);
      partes.push(c.estoqueEstornado ? 'estoque devolvido' : 'estoque não devolvido');
      return `${c.repetido ? 'Repetição sem nova alteração: ' : ''}${partes.join(' · ')}`;
    }
  }
}

export function frasePedidoCancelado(pedidoNumero?: number | null, comandaNumero?: number | null): string {
  return `Pedido${pedidoNumero != null ? ` nº ${pedidoNumero}` : ''}${daComanda(comandaNumero)} cancelado: nenhum item ativo`;
}

export function registrarCancelamentoItem(c: CancelamentoItem, scope?: ActionScope): void {
  addActionEntity('item_comanda', c.itemId, scope);
  addActionEntity('produto', c.produtoId, scope);
  addActionEntity('pedido', c.pedidoId, scope);
  setActionLabel('app.cancelamento.tipo', c.tipo, scope);
  setActionLabel('app.cancelamento.quantidade', c.quantidade, scope);
  if (c.estacao && ESTACAO[c.estacao]) setActionLabel('app.cancelamento.estacao', ESTACAO[c.estacao].nome.toLowerCase(), scope);
  setActionLabel('app.cancelamento.motivo', c.motivo?.trim(), scope);
  if (c.tratamentoEstoque) setActionLabel('app.cancelamento.tratamento_estoque', TRATAMENTO[c.tratamentoEstoque], scope);
  if (c.tipo === 'entregue') setActionLabel('app.cancelamento.estoque_estornado', Boolean(c.estoqueEstornado), scope);
  if (c.valorRetirado !== undefined) setActionLabel('app.cancelamento.valor_retirado', c.valorRetirado, scope);
  if (c.pedidoCancelado) setActionLabel('app.cancelamento.pedido_cancelado', true, scope);
  addActionFact(fraseCancelamentoItem(c), scope);
  if (c.pedidoCancelado) addActionFact(frasePedidoCancelado(c.pedidoNumero, c.comandaNumero), scope);
}

export function registrarCancelamentoComanda(
  c: { comandaNumero?: number | null; pedidosAguardando: number },
  scope?: ActionScope,
): void {
  setActionLabel('app.cancelamento.tipo', 'comanda', scope);
  const aguardando = c.pedidosAguardando > 0
    ? `; ${c.pedidosAguardando} pedido(s) aguardando a cozinha/bar confirmar o cancelamento`
    : '';
  addActionFact(`Cancelada a comanda${c.comandaNumero != null ? ` nº ${c.comandaNumero}` : ''}${aguardando}`, scope);
}
