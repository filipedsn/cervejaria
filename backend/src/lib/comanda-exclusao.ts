import type { Prisma } from '@prisma/client';

/**
 * TAP-223: o banco não apaga mais comanda em cascata (Comanda→Evento,
 * Comanda→Cliente, ItemComanda/Pagamento/Pedidos→Comanda são Restrict).
 * Os fluxos que antes contavam com a cascata agem de forma explícita. A
 * exclusão de evento saiu com o modelo por evento (TAP-220), então só resta a
 * exclusão de cliente.
 */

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
