import type { Prisma } from '@prisma/client';

/**
 * TAP-223: o banco não apaga mais comanda em cascata (Comanda→Evento,
 * Comanda→Cliente, ItemComanda/Pagamento/Pedidos→Comanda são Restrict).
 * Os fluxos que antes contavam com a cascata usam estas funções e apagam ou
 * desvinculam só o que é permitido, de forma explícita.
 */

export const MOTIVO_CANCELADA_COM_FINANCEIRO =
  'Há comanda cancelada com pagamento ou conta a receber registrada. O histórico financeiro não pode ser apagado.';

type Db = Pick<
  Prisma.TransactionClient,
  'comanda' | 'pagamento' | 'contaReceber' | 'pedidoCliente' | 'pedidoOperacao' | 'itemComanda'
>;

/**
 * Apaga as comandas CANCELADAS de um evento que está sendo excluído (o que a
 * cascata fazia). Recusa se alguma delas tiver pagamento ou conta a receber.
 * Chame dentro da transação que exclui o evento, depois das checagens que
 * recusam evento com comanda aberta ou fechada.
 */
export async function apagarComandasCanceladasDoEvento(
  db: Db,
  eventoId: string,
): Promise<{ ok: true; apagadas: number } | { ok: false; motivo: string }> {
  const canceladas = await db.comanda.findMany({
    where: { eventoId, status: 'CANCELADA' },
    select: { id: true },
  });
  const ids = canceladas.map((c) => c.id);
  if (ids.length === 0) return { ok: true, apagadas: 0 };

  const [pagamentos, contas] = await Promise.all([
    db.pagamento.count({ where: { comandaId: { in: ids } } }),
    db.contaReceber.count({ where: { comandaId: { in: ids } } }),
  ]);
  if (pagamentos > 0 || contas > 0) return { ok: false, motivo: MOTIVO_CANCELADA_COM_FINANCEIRO };

  // Filhos primeiro: itens do pedido do portal, histórico da fila e opcionais
  // do item continuam em cascata a partir dos próprios pais.
  await db.pedidoCliente.deleteMany({ where: { comandaId: { in: ids } } });
  await db.pedidoOperacao.deleteMany({ where: { comandaId: { in: ids } } });
  await db.itemComanda.deleteMany({ where: { comandaId: { in: ids } } });
  const apagadas = await db.comanda.deleteMany({ where: { id: { in: ids }, status: 'CANCELADA' } });
  return { ok: true, apagadas: apagadas.count };
}

/**
 * Exclusão de cliente: as comandas CANCELADAS ficam (histórico da venda) e só
 * perdem o vínculo com o cliente. Antes a cascata as apagava junto.
 */
export async function desvincularComandasCanceladasDoCliente(
  db: Pick<Prisma.TransactionClient, 'comanda'>,
  clienteId: string,
): Promise<number> {
  const result = await db.comanda.updateMany({
    where: { clienteId, status: 'CANCELADA' },
    data: { clienteId: null },
  });
  return result.count;
}
