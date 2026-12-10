/**
 * TAP-209 — frases de negócio de escritas que não passam por transação
 * registrada (registrarTransacao) e por isso saíam com a frase genérica
 * "<ação> · <tela> · <status> · n comando(s) SQL". Funções puras, testadas em
 * functional-trail.test.ts; os handlers chamam addActionFact(frase) depois
 * que a mudança foi gravada. Só número visível, produto, quantidade e valor:
 * nada de id interno (fica nas entidades) nem dado pessoal.
 */

const FORMATO_REAIS = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Valor em reais como a tela mostra, com separador de milhar: 2367 vira "R$ 2.367,00". */
export const reais = (v: number) => `R$ ${FORMATO_REAIS.format(Number.isFinite(v) ? v : 0)}`;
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

export type ResumoFechamentoCaixa = {
  /** Soma das diferenças sem sinal (dinheiro, Pix, débito e crédito), em centavos. */
  divergenciaCentavos: number;
  /** Total esperado (gaveta em dinheiro + Pix + débito + crédito), em centavos. */
  esperadoCentavos: number;
  /** Total contado nos quatro campos, em centavos. */
  contadoCentavos: number;
  /** Os quatro contados vieram zerados com valor esperado: ninguém contou o caixa. */
  semContagem: boolean;
};

type ValoresPorForma = { dinheiro?: unknown; pix?: unknown; cartaoDebito?: unknown; cartaoCredito?: unknown } | null | undefined;

const emCentavos = (v: unknown) => {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
};

/** Totais do fechamento a partir do resumo do caixa (esperado, contado e diferenças por forma). */
export function resumoFechamentoCaixa(r: {
  gaveta?: { esperadoDinheiro?: unknown } | null;
  esperado?: ValoresPorForma;
  contado?: ValoresPorForma;
  diferencas?: ValoresPorForma;
}): ResumoFechamentoCaixa {
  const esperadoCentavos = emCentavos(r.gaveta?.esperadoDinheiro ?? r.esperado?.dinheiro)
    + emCentavos(r.esperado?.pix) + emCentavos(r.esperado?.cartaoDebito) + emCentavos(r.esperado?.cartaoCredito);
  const contados = [r.contado?.dinheiro, r.contado?.pix, r.contado?.cartaoDebito, r.contado?.cartaoCredito].map(emCentavos);
  const contadoCentavos = contados.reduce((a, b) => a + b, 0);
  const d = r.diferencas;
  const divergenciaCentavos = d
    ? [d.dinheiro, d.pix, d.cartaoDebito, d.cartaoCredito].reduce<number>((a, v) => a + Math.abs(emCentavos(v)), 0)
    : 0;
  return { divergenciaCentavos, esperadoCentavos, contadoCentavos, semContagem: contados.every((c) => c === 0) && esperadoCentavos > 0 };
}

/**
 * "Caixa fechado sem contagem — esperado R$ 1.400,00" (os quatro contados zerados),
 * "Caixa fechado sem diferença" ou
 * "Caixa fechado com diferença de R$ 80,00 (esperado R$ 1.480,00, contado R$ 1.400,00)".
 */
export function fraseFechamentoCaixa(r: ResumoFechamentoCaixa): string {
  const esperado = reais(r.esperadoCentavos / 100);
  if (r.semContagem) return `Caixa fechado sem contagem — esperado ${esperado}`;
  if (r.divergenciaCentavos === 0) return 'Caixa fechado sem diferença';
  return `Caixa fechado com diferença de ${reais(r.divergenciaCentavos / 100)} (esperado ${esperado}, contado ${reais(r.contadoCentavos / 100)})`;
}

/** Preferências da tela de comandas (PATCH /api/cervejaria/operacao) → como a tela chama. */
const PREFERENCIA_COMANDAS: Record<string, string> = {
  exibirKpisComanda: 'indicadores na comanda',
  comandasColunaUnica: 'comandas em coluna única',
  comandasAlarmeAtivo: 'alarme de comandas',
  comandasAlarmeIntervaloSegundos: 'intervalo do alarme',
};

function valorPreferencia(campo: string, valor: unknown): string {
  if (typeof valor === 'boolean') return valor ? 'ligado' : 'desligado';
  if (campo === 'comandasAlarmeIntervaloSegundos' && typeof valor === 'number') return `${valor} s`;
  return String(valor);
}

/**
 * "Preferências da tela de comandas alteradas: alarme de comandas ligado (antes desligado) · intervalo do alarme 30 s (antes 15 s)".
 * `antes` é o valor salvo antes da mudança; sem ele a frase traz só o novo.
 */
export function fraseOperacaoComandas(novo: Record<string, unknown>, antes?: Record<string, unknown> | null): string {
  const partes: string[] = [];
  for (const [campo, rotulo] of Object.entries(PREFERENCIA_COMANDAS)) {
    const valor = novo[campo];
    if (valor === undefined) continue;
    const anterior = antes?.[campo];
    const mudou = anterior !== undefined && anterior !== null && anterior !== valor;
    const igual = anterior !== undefined && anterior !== null && anterior === valor;
    partes.push(`${rotulo} ${valorPreferencia(campo, valor)}${mudou ? ` (antes ${valorPreferencia(campo, anterior)})` : igual ? ' (sem mudança)' : ''}`);
  }
  if (!partes.length) return 'Preferências da tela de comandas salvas sem mudanças';
  return `Preferências da tela de comandas alteradas: ${partes.join(' · ')}`;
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

/** TAP-232: parte da conta paga com a comanda aberta, escolhendo itens. */
export function fraseItensPagos(p: {
  comandaNumero?: number | null;
  linhas: Array<{ nome: string; quantidade: number }>;
  valor: number;
  falta: number;
}): string {
  const itens = p.linhas.map((linha) => `${linha.quantidade}x ${linha.nome}`).join(', ');
  return `Pagos ${itens}${daComanda(p.comandaNumero)} · ${reais(p.valor)} · falta ${reais(p.falta)}`;
}
