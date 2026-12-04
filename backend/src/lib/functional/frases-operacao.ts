/**
 * TAP-209 — frases de negócio de escritas que não passam por transação
 * registrada (registrarTransacao) e por isso saíam com a frase genérica
 * "<ação> · <tela> · <status> · n comando(s) SQL". Funções puras, testadas em
 * functional-trail.test.ts; os handlers chamam addActionFact(frase) depois
 * que a mudança foi gravada. Só número visível, produto, quantidade e valor:
 * nada de id interno (fica nas entidades) nem dado pessoal.
 */

export const reais = (v: number) => `R$ ${v.toFixed(2).replace('.', ',')}`;
const daComanda = (numero?: number | null) => (numero != null ? ` da comanda nº ${numero}` : ' da comanda');
const naComanda = (numero?: number | null) => (numero != null ? ` na comanda nº ${numero}` : ' na comanda');
const volume = (ml?: number | null) => (ml && ml > 1 ? ` ${ml} ml` : '');

export function fraseTrocaChope(tapNumero: number, anterior: string | null | undefined, novo: string): string {
  return `Tap ${tapNumero}: ${anterior ?? 'vazio'} → ${novo}`;
}

export function fraseRemocaoChope(tapNumero: number): string {
  return `Chope retirado da tap ${tapNumero} (tap vazia)`;
}

export function fraseCardapioTurno(c: { cardapioNome?: string | null; produtos: number; montadoNaHora: boolean }): string {
  const origem = c.montadoNaHora ? 'montado na hora' : c.cardapioNome ? `cardápio "${c.cardapioNome}"` : 'cardápio';
  return `Cardápio do turno definido: ${origem} · ${c.produtos} produto(s)`;
}

export function frasePrecoCardapio(p: { produto?: string | null; volumeMl?: number | null; precoUnit: number; escopo: 'TURNO' | 'TEMPLATE' }): string {
  const onde = p.escopo === 'TEMPLATE' ? 'no turno e no cardápio salvo' : 'só neste turno';
  return `Preço de ${p.produto || 'produto'}${volume(p.volumeMl)} alterado para ${reais(p.precoUnit)} (${onde})`;
}

export function fraseClienteComanda(comandaNumero: number | null | undefined, vinculou: boolean): string {
  return vinculou ? `Cliente vinculado à comanda${comandaNumero != null ? ` nº ${comandaNumero}` : ''}` : `Cliente desvinculado${daComanda(comandaNumero)}`;
}

export function fraseAvisoCliente(p: { pedidoNumero?: number | null; comandaNumero?: number | null; repetido?: boolean }): string {
  const pedido = p.pedidoNumero != null ? `pedido nº ${p.pedidoNumero}` : 'pedido';
  return p.repetido
    ? `Aviso ao cliente já estava registrado (${pedido}${daComanda(p.comandaNumero)})`
    : `Cliente avisado pelo WhatsApp: ${pedido}${daComanda(p.comandaNumero)} pronto`;
}

export function fraseSolicitacaoPagamentoAtendida(comandaNumero?: number | null): string {
  return `Pedido de conta${daComanda(comandaNumero)} atendido no balcão (saiu da fila de solicitações)`;
}

export function fraseEstoqueMinimo(produto: string | null | undefined, minimo: number | null): string {
  return minimo === null
    ? `Estoque mínimo de ${produto || 'produto'} em branco (sem alerta de estoque baixo)`
    : `Estoque mínimo de ${produto || 'produto'} definido em ${minimo}`;
}

export function fraseQuantidadeItem(p: { nome?: string | null; de: number; para: number; comandaNumero?: number | null }): string {
  if (p.de === p.para) return `Quantidade de ${p.nome || 'item'} mantida em ${p.para}${naComanda(p.comandaNumero)} (nada mudou)`;
  const verbo = p.para > p.de ? 'aumentada' : 'reduzida';
  return `Quantidade de ${p.nome || 'item'} ${verbo} de ${p.de} para ${p.para}${naComanda(p.comandaNumero)}`;
}

/** Campos da configuração operacional → como a tela chama. Campo sem tradução sai pelo nome técnico. */
const CAMPO_CONFIG: Record<string, string> = {
  plannedOperationsEnabled: 'operações planejadas',
  tapsEnabled: 'torneiras',
  inventoryEnabled: 'controle de estoque',
  kitchenEnabled: 'cozinha',
  kitchenItemsChargeAtLaunch: 'cobrar itens da cozinha ao lançar',
  allowCloseComandaWithPendingKitchenOrders: 'fechar comanda com pedido na cozinha',
  barEnabled: 'bar',
  barItemsChargeAtLaunch: 'cobrar itens do bar ao lançar',
  allowCloseComandaWithPendingBarOrders: 'fechar comanda com pedido no bar',
  agendaEnabled: 'agenda',
  whatsappPedidoProntoEnabled: 'aviso de pedido pronto pelo WhatsApp',
  whatsappPedidoProntoNaCozinha: 'aviso feito na tela da cozinha',
  whatsappPedidoProntoNoBar: 'aviso feito na tela do bar',
};

/** "ligou cozinha · desligou bar · modo evento · 20 mesas". Ignora campos de controle (confirmação). */
export function fraseConfiguracaoOperacional(body: Record<string, unknown>): string {
  const partes: string[] = [];
  for (const [campo, valor] of Object.entries(body)) {
    if (valor === undefined || campo === 'confirmacaoEstoque') continue;
    if (campo === 'operationMode') partes.push(`modo ${valor === 'EVENTO' ? 'evento' : 'caixa'}`);
    else if (campo === 'quantidadeMesas') partes.push(`${String(valor)} mesa(s)`);
    else if (campo === 'completeInitialSetup') { if (valor === true) partes.push('configuração inicial concluída'); }
    else if (typeof valor === 'boolean') partes.push(`${valor ? 'ligou' : 'desligou'} ${CAMPO_CONFIG[campo] ?? campo}`);
    else partes.push(`${CAMPO_CONFIG[campo] ?? campo}: ${String(valor)}`);
  }
  if (!partes.length) return 'Configuração da operação salva sem mudanças';
  const lista = partes.length > 6 ? `${partes.slice(0, 6).join(' · ')} · e mais ${partes.length - 6}` : partes.join(' · ');
  return `Configuração da operação alterada: ${lista}`;
}
