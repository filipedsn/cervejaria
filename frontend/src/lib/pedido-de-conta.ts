/** Conta pedida pelo cliente no portal. O horário faz parte da identidade: pedir de novo é outro pedido. */
export type PedidoDeConta = { comandaId: string; solicitadoEm: string };

type ComandaComPedido = { id: string; status: string; solicitacaoPagamentoEm?: string | null };

/** Já vistos neste aparelho desde que o app abriu: não avisam (de novo). */
const conhecidos = new Set<string>();
/** Chegaram com o app aberto: o alarme da lista insiste neles até alguém resolver. */
const chamando = new Set<string>();

const chave = (pedido: PedidoDeConta) => `${pedido.comandaId}|${pedido.solicitadoEm}`;

export function pedidosDeContaPendentes(comandas: readonly ComandaComPedido[]): PedidoDeConta[] {
  return comandas.flatMap((comanda) =>
    comanda.status === 'ABERTA' && comanda.solicitacaoPagamentoEm
      ? [{ comandaId: comanda.id, solicitadoEm: comanda.solicitacaoPagamentoEm }]
      : [],
  );
}

/** O que já estava pendente quando a tela abriu aparece no selo, mas não apita. */
export function anotarPedidosJaExistentes(pedidos: readonly PedidoDeConta[]): void {
  for (const pedido of pedidos) conhecidos.add(chave(pedido));
}

/** Diz se há pedido novo. O mesmo pedido chega pelo aviso do servidor e pela consulta: só o primeiro vale. */
export function registrarNovosPedidosDeConta(pedidos: readonly PedidoDeConta[]): boolean {
  const novos = pedidos.map(chave).filter((item) => !conhecidos.has(item));
  for (const item of novos) {
    conhecidos.add(item);
    chamando.add(item);
  }
  return novos.length > 0;
}

export function temPedidoDeContaChamando(pendentes: readonly PedidoDeConta[]): boolean {
  return pendentes.some((pedido) => chamando.has(chave(pedido)));
}
