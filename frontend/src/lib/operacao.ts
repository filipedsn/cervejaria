import { itemCobradoAoLancar, type CobrancaAoLancar, type EstacaoPreparo } from './estacao';

export interface ProdutoOperacao {
  id: string;
  nome: string;
  categoria: string | null;
  tipo?: 'BEBIDA' | 'COMIDA';
  formato?: 'CHOPE' | 'LATA' | 'LONGNECK' | 'GARRAFA' | 'OUTRO' | null;
  precos?: Array<{ volumeMl: number; preco: number | string }>;
  /** Volume da variante de chope dentro de um cardápio/turno; 0 representa item unitário. */
  volumeMl?: number;
  precoUnit: string;
  /** Preço do template quando turno/cardápio vinculado; senão igual ao catálogo. */
  precoEfetivo?: number;
  /** True quando há override gravado só neste turno. */
  precoOverrideTurno?: boolean;
  exigePreparo: boolean;
  estacaoPreparo?: EstacaoPreparo;
  prepararEmPedidoSeparado?: boolean;
  controlaEstoque: boolean;
  /** Sem saldo no ponto de venda. Vem para todos, inclusive quem não pode consultar quantidades. */
  esgotado?: boolean;
  ativo: boolean;
  ordem: number;
  /** Combo: o preço é a soma das escolhas; estoque e preparo seguem cada componente. */
  combo?: boolean;
  gruposOpcionais?: GrupoOpcionalProduto[];
}

/** Compatibilidade: o cadastro antigo do caixa gravava unitários com formato nulo e preço volume 1. */
export function isChopeOperacao(produto: Pick<ProdutoOperacao, 'tipo' | 'formato' | 'categoria' | 'precos'>): boolean {
  if (produto.tipo !== 'BEBIDA') return false;
  if (produto.formato === 'CHOPE') return true;
  if (produto.formato) return false;
  const precoUnitarioLegado = produto.categoria?.toLowerCase() !== 'chope'
    && produto.precos?.length === 1
    && produto.precos[0]?.volumeMl === 1;
  return !precoUnitarioLegado;
}

/** Chope eligibility for tap setup is intentionally stricter than legacy sale classification. */
export function isChopeConfiguravelNaTapOperacao(produto: Pick<ProdutoOperacao, 'tipo' | 'formato' | 'categoria'>): boolean {
  if (produto.tipo !== 'BEBIDA') return false;
  if (produto.formato === 'CHOPE') return true;
  return produto.formato == null && produto.categoria?.trim().toLocaleLowerCase('pt-BR') === 'chope';
}

export interface OpcaoProduto { id: string; nome: string; precoAdicional: number | string; quantidade?: number; }
export interface GrupoOpcionalProduto { id: string; nome: string; obrigatorio: boolean; maximo: number; opcoes: OpcaoProduto[]; }

export interface CardapioOperacaoItem {
  produtoId: string;
  volumeMl?: number;
  precoUnit: number;
  produto?: ProdutoOperacao;
}

export interface CardapioOperacao {
  id: string;
  nome: string;
  ativo: boolean;
  cervejariaId: string;
  produtoIds: string[];
  itens?: CardapioOperacaoItem[];
  produtos?: ProdutoOperacao[];
  itemCount?: number;
}

export interface CardapioTurnoOperacao {
  produtos: ProdutoOperacao[];
  produtoIds: string[];
  catalogo: ProdutoOperacao[];
  editavel: boolean;
  cardapioId?: string | null;
  cardapioNome?: string | null;
}

export type TurnoCardapioModo = 'salvo' | 'montar' | null;

export interface TurnoCardapioFormState {
  cardapioModo: TurnoCardapioModo;
  cardapioId: string;
  produtoIds: string[];
}

export function defaultTurnoCardapioForm(): TurnoCardapioFormState {
  return { cardapioModo: null, cardapioId: '', produtoIds: [] };
}

export function buildTurnoCardapioAbrirPayload(form: TurnoCardapioFormState) {
  if (form.cardapioModo === 'salvo' && form.cardapioId) {
    return { cardapioId: form.cardapioId };
  }
  if (form.cardapioModo === 'montar' && form.produtoIds.length > 0) {
    return { produtoIds: form.produtoIds };
  }
  return null;
}

/** URL de produtos operacionais do turno (PDV/comanda). */
export function produtosOperacionaisUrl(pontoVendaId: string) {
  return `/api/operacao/produtos?pontoVendaId=${encodeURIComponent(pontoVendaId)}`;
}

/** Categorias padrao do catalogo do operacao (espelha backend). */
export const CATEGORIAS_PRODUTO_OPERACAO = [
  'Bebidas',
  'Cervejas',
  'Drinks',
  'Porções',
  'Lanches',
  'Salgados',
  'Doces e sobremesas',
  'Combos',
  'Outros',
] as const;

export type CategoriaProdutoOperacao = (typeof CATEGORIAS_PRODUTO_OPERACAO)[number] | 'Chope';

const categoriasSet = new Set<string>(CATEGORIAS_PRODUTO_OPERACAO);

export function isCategoriaProdutoOperacao(value: string): value is CategoriaProdutoOperacao {
  return categoriasSet.has(value) || value === 'Chope';
}

export function normalizeCategoriaProduto(value: string | null | undefined): string {
  if (!value?.trim()) return 'Outros';
  const trimmed = value.trim();
  if (trimmed.toLowerCase() === 'chope') return 'Chope';
  const exact = CATEGORIAS_PRODUTO_OPERACAO.find((c) => c.toLowerCase() === trimmed.toLowerCase());
  if (exact) return exact;

  const lower = trimmed.toLowerCase();
  if (lower === 'outro') return 'Outros';
  if (lower.includes('cervej')) return 'Cervejas';
  if (lower.includes('drink') || lower.includes('coquetel')) return 'Drinks';
  if (lower.includes('porç') || lower.includes('porc')) return 'Porções';
  if (lower.includes('lanche') || lower.includes('hamb')) return 'Lanches';
  if (lower.includes('salg') || lower.includes('pastel') || lower.includes('coxinh')) return 'Salgados';
  if (lower.includes('doce') || lower.includes('sobremesa') || lower.includes('sobremesas')) return 'Doces e sobremesas';
  if (lower.includes('combo') || lower.includes('promo')) return 'Combos';
  if (lower.includes('beb')) return 'Bebidas';

  return trimmed;
}

export type GrupoProdutoOperacao = 'chope' | 'bebidas' | 'comidas' | 'outros';

/** Classificação comum aos seletores de produto, independente do modo de operação. */
export function classificarGrupoProdutoOperacao(
  produto: { tipo?: 'BEBIDA' | 'COMIDA'; formato?: ProdutoOperacao['formato']; categoria?: string | null; precos?: ProdutoOperacao['precos'] },
): GrupoProdutoOperacao {
  const categoriaOriginal = (produto.categoria ?? '').trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('pt-BR');
  const categoriaNormalizada = normalizeCategoriaProduto(produto.categoria).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('pt-BR');
  const categorias = [categoriaOriginal, categoriaNormalizada];
  if (isChopeOperacao({ tipo: produto.tipo ?? 'COMIDA', formato: produto.formato, categoria: produto.categoria ?? null, precos: produto.precos }) || produto.formato === 'CHOPE' || categorias.includes('chope')) return 'chope';
  if (categorias.includes('outros')) return 'outros';
  if (categorias.some((categoria) => ['porcoes', 'lanches', 'salgados', 'doces e sobremesas', 'combos'].includes(categoria))) return 'comidas';
  if (categorias.some((categoria) => ['bebidas', 'cervejas', 'drinks'].includes(categoria))) return 'bebidas';
  if (produto.tipo === 'COMIDA') return 'comidas';
  if (produto.tipo === 'BEBIDA') return 'bebidas';
  return 'outros';
}

export type FormaPagamento = 'DINHEIRO' | 'PIX' | 'CARTAO_DEBITO' | 'CARTAO_CREDITO';

export const FORMAS_PAGAMENTO: Array<{ valor: FormaPagamento; label: string }> = [
  { valor: 'DINHEIRO', label: 'Dinheiro' },
  { valor: 'PIX', label: 'Pix' },
  { valor: 'CARTAO_DEBITO', label: 'Débito' },
  { valor: 'CARTAO_CREDITO', label: 'Crédito' },
];

export type TipoComanda = 'AVULSA' | 'APELIDO' | 'MESA' | 'FICHA';

export const TIPOS_COMANDA: Array<{ valor: Exclude<TipoComanda, 'AVULSA'>; label: string }> = [
  { valor: 'APELIDO', label: 'Apelido' },
  { valor: 'MESA', label: 'Mesa' },
  { valor: 'FICHA', label: 'Ficha' },
];

export interface ItemPedido {
  id: string;
  produtoId: string;
  tapId?: string | null;
  nome: string;
  precoUnit: number;
  quantidade: number;
  volumeMl: number;
  subtotal: number;
  /** TAP-232: unidades já pagas com a comanda aberta (pagamento parcial por itens). */
  quantidadePaga?: number;
  exigePreparo: boolean;
  /** Estação do preparo; ausente em respostas antigas = Cozinha. */
  estacaoPreparo?: EstacaoPreparo;
  /** Confirmação Servir do balcão (item sem preparo). */
  balcaoAtendidoEm?: string | null;
  cancelamentoPendenteEm?: string | null;
  canceladoEm?: string | null;
  cancelamentosEntregue?: Array<{
    id: string;
    quantidade: number;
    valorRetirado: number;
    motivo: string;
    tratamentoEstoque: string;
    createdAt: string;
  }>;
  paraViagem?: boolean;
  observacao?: string | null;
  opcionais?: Array<{ id: string; nome: string; precoAdicional: number; quantidade: number }>;
  /** Componente de um combo; itens da mesma venda do combo compartilham `instanciaId`. */
  combo?: { instanciaId: string; produtoId: string | null; nome: string; grupoNome: string | null } | null;
}

export type StatusPedido = 'RECEBIDO' | 'EM_PREPARO' | 'PRONTO' | 'ENTREGUE' | 'CANCELAMENTO_PENDENTE' | 'CANCELADO';

export interface PedidoOperacao {
  id: string;
  numero: number;
  status: StatusPedido;
  paraViagem?: boolean;
  observacao: string | null;
  createdAt: string;
  clienteAvisadoEm?: string | null;
  /** PORTAL: feito pelo cliente no autoatendimento; EQUIPE: lançado pela equipe. */
  origem?: 'PORTAL' | 'EQUIPE';
  itens: ItemPedido[];
}

/** Ordena as senhas da comanda pelo número, da maior para a menor. */
export function ordenarPedidosPorSenhaDecrescente(pedidos: PedidoOperacao[]): PedidoOperacao[] {
  return [...pedidos].sort((a, b) => {
    if (a.numero !== b.numero) return b.numero - a.numero;
    const dataA = Date.parse(a.createdAt);
    const dataB = Date.parse(b.createdAt);
    if (Number.isFinite(dataA) && Number.isFinite(dataB)) return dataB - dataA;
    return 0;
  });
}

/** O pedido como a estação (cozinha ou bar) vê: só os itens de preparo e de quem é a conta. */
export interface PedidoCozinha {
  id: string;
  numero: number;
  status: StatusPedido;
  estacao?: EstacaoPreparo | null;
  paraViagem?: boolean;
  observacao: string | null;
  createdAt: string;
  /** Inicio do status atual — cronometro reinicia a cada transicao na cozinha. */
  statusDesde: string;
  /** Preenchido ao marcar entregue; congela o tempo total do pedido. */
  entregueEm: string | null;
  /** false quando a comanda já foi paga: o servidor recusa o pedido de cancelamento da estação. */
  cancelavelNaEstacao?: boolean;
  comanda: {
    id: string;
    tipo: TipoComanda;
    identificador: string | null;
    numero?: number | null;
    cliente?: { id: string; nome: string; telefone: string | null } | null;
  };
  itens: Array<{
    id: string;
    nome: string;
    quantidade: number;
    cancelamentoPendente?: boolean;
    precoUnit: number;
    paraViagem?: boolean;
    observacao?: string | null;
    opcionais?: Array<{ id: string; nome: string; precoAdicional: number; quantidade: number }>;
    comboNome?: string | null;
  }>;
}

export interface PagamentoOperacao {
  id: string;
  forma: FormaPagamento;
  valor: number;
  valorRecebido: number | null;
  troco: number | null;
  pagoEm: string;
  sessaoCaixaId?: string | null;
}

export interface ComandaOperacao {
  id: string;
  tipo: TipoComanda;
  identificador: string | null;
  numero?: number | null;
  status: 'ABERTA' | 'FECHADA' | 'CANCELADA';
  pontoVendaId: string;
  createdAt: string;
  fechadaEm: string | null;
  subtotal: number;
  desconto: number;
  total: number;
  valorEmAberto: number;
  /** TAP-232: já pago escolhendo itens com a comanda aberta. */
  pago?: number;
  /** TAP-232: o que o fechamento ainda cobra (total menos o pago). */
  falta?: number;
  solicitacaoPagamentoEm?: string | null;
  cliente: { id: string; nome: string; telefone: string | null; email?: string | null } | null;
  pedidos: PedidoOperacao[];
  pagamentos: PagamentoOperacao[];
  contaPendente?: { id: string; valorOriginal: number; recebido: number; saldo: number } | null;
  /** TAP-233: contas que o cliente desta comanda deixou pendentes em outros dias. */
  pendenciasCliente?: PendenciasCliente;
}

export interface ContaPendenteOperacao {
  id: string;
  cliente: { id: string; nome: string; telefone: string | null };
  comanda: {
    id: string;
    numero: number | null;
    identificador: string | null;
    tipo: string;
    fechadaEm: string | null;
    diaOperacional?: string | null;
    pontoVenda: { id: string; nome: string } | null;
    itens: Array<{ nome: string | null; quantidade: number; volumeMl?: number; observacao?: string | null }>;
  };
  valorOriginal: number;
  recebido: number;
  saldo: number;
  createdAt: string;
  pagamentos: PagamentoOperacao[];
}

export interface LinhaCarrinho {
  produto: ProdutoOperacao;
  quantidade: number;
  tapId?: string;
  volumeMl?: number;
  precoUnit?: number;
  paraViagem?: boolean;
  observacao?: string;
  opcionais?: Array<{ opcionalId: string; nome: string; precoAdicional: number; quantidade: number }>;
  combo?: { escolhas: Array<{ grupoId: string; opcaoIds: string[] }>; resumo: string[] };
}

/**
 * Identidade de uma linha do carrinho: o mesmo produto com opcionais, observação, viagem,
 * Tap, volume ou escolhas de combo diferentes ocupa outra linha.
 */
export function chaveLinhaCarrinho(
  produtoId: string,
  linha: Pick<LinhaCarrinho, 'tapId' | 'volumeMl' | 'paraViagem' | 'observacao' | 'opcionais' | 'combo'> = {},
): string {
  // `undefined` vira null dentro do array, então "não informado" continua diferente de `false`.
  return JSON.stringify([
    produtoId, linha.tapId, linha.volumeMl, linha.paraViagem, linha.observacao,
    linha.opcionais ?? [], linha.combo?.escolhas ?? null,
  ]);
}

/** O que diferencia esta linha de outra do mesmo produto. */
export function detalhesLinhaCarrinho(linha: LinhaCarrinho): string {
  return [
    ...(linha.combo?.resumo ?? []),
    ...(linha.opcionais ?? []).map((opcional) => opcional.quantidade > 1 ? `${opcional.quantidade}x ${opcional.nome}` : opcional.nome),
    ...(linha.observacao ? [linha.observacao] : []),
    ...(linha.paraViagem ? ['Para viagem'] : []),
  ].join(' · ');
}

export function totalCarrinho(linhas: LinhaCarrinho[]): number {
  const centavos = linhas.reduce(
    (soma, linha) => soma + (Math.round((linha.precoUnit ?? Number(linha.produto.precoUnit)) * 100) + (linha.opcionais ?? []).reduce((v, o) => v + Math.round(o.precoAdicional * 100) * o.quantidade, 0)) * linha.quantidade,
    0,
  );
  return centavos / 100;
}

/** Aceita "12,50" e "12.50", que e como o operador digita no celular. */
export function parseValor(entrada: string): number {
  return Number(entrada.replace(/\s/g, '').replace(',', '.'));
}

export function rotuloComanda(
  comanda: Pick<ComandaOperacao, 'tipo' | 'identificador' | 'numero'>,
): string {
  if (comanda.tipo === 'AVULSA') return comanda.identificador?.trim() || 'Venda avulsa';
  const prefixo = comanda.tipo === 'MESA' ? 'Mesa' : comanda.tipo === 'FICHA' ? 'Ficha' : '';
  const base = prefixo ? `${prefixo} ${comanda.identificador}` : (comanda.identificador ?? '');
  return base;
}

/** Tempo desde a abertura, curto: "5 min", "1h05". O primeiro minuto já conta como 1. */
export function tempoDecorrido(desde: string, agora = Date.now()): string {
  const minutos = Math.max(1, Math.floor((agora - new Date(desde).getTime()) / 60_000));
  if (minutos < 60) return `${minutos} min`;
  const horas = Math.floor(minutos / 60);
  return horas < 24 ? `${horas}h${String(minutos % 60).padStart(2, '0')}` : `${Math.floor(horas / 24)} d`;
}

/** Segunda linha do cartão da comanda: cliente (se já não for o título), itens e tempo ou hora do fechamento. */
export function detalheComanda(
  comanda: Pick<ComandaOperacao, 'tipo' | 'identificador' | 'numero' | 'cliente' | 'pedidos' | 'createdAt' | 'fechadaEm'>,
  agora = Date.now(),
): { cliente: string | null; situacao: string } {
  const cliente = comanda.cliente?.nome.trim();
  const itens = totalItensComanda(comanda);
  const tempo = comanda.fechadaEm
    ? `fechada às ${new Date(comanda.fechadaEm).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`
    : tempoDecorrido(comanda.createdAt, agora);
  return {
    cliente: cliente && cliente.toLocaleLowerCase('pt-BR') !== rotuloComanda(comanda).trim().toLocaleLowerCase('pt-BR') ? cliente : null,
    situacao: `${itens === 1 ? '1 item' : `${itens} itens`} · ${tempo}`,
  };
}

/**
 * Número sequencial interno da venda. Não é a identificação operacional da
 * mesa e, por isso, só deve aparecer onde a auditoria da comanda é útil.
 */
export function rotuloInternoComanda(comanda: Pick<ComandaOperacao, 'numero'>): string | null {
  return comanda.numero == null ? null : `Comanda #${comanda.numero}`;
}

function numeroMesa(identificador: string | null): bigint | null {
  const match = identificador?.trim().match(/^\d+$/);
  return match ? BigInt(match[0]) : null;
}

export interface MesaOperacional {
  numero: number;
  comanda: ComandaOperacao | null;
}

/**
 * Cria as posições físicas 1..N e associa as comandas abertas. Mesas já
 * ocupadas acima do limite configurado continuam visíveis para que uma
 * redução da configuração nunca esconda uma comanda em aberto.
 */
export function mesasOperacionais(
  quantidadeMesas: number,
  comandasAbertas: ComandaOperacao[],
): MesaOperacional[] {
  const abertasPorNumero = new Map<number, ComandaOperacao>();
  for (const comanda of comandasAbertas) {
    if (comanda.tipo !== 'MESA' || !comanda.identificador) continue;
    const numero = Number(comanda.identificador.trim());
    if (!Number.isSafeInteger(numero) || numero < 1) continue;
    abertasPorNumero.set(numero, comanda);
  }

  const mesasConfiguradas = Array.from({ length: quantidadeMesas }, (_, index) => {
    const numero = index + 1;
    return { numero, comanda: abertasPorNumero.get(numero) ?? null };
  });

  const mesasOcupadasForaDoLimite = [...abertasPorNumero.entries()]
    .filter(([numero]) => numero > quantidadeMesas)
    .sort(([a], [b]) => a - b)
    .map(([numero, comanda]) => ({ numero, comanda }));

  return [...mesasConfiguradas, ...mesasOcupadasForaDoLimite];
}

/**
 * A operação encontra primeiro as mesas físicas, em ordem natural. O número
 * sequencial da comanda nunca participa desta ordem, pois ele muda a cada
 * abertura da mesma mesa.
 */
function compararComandasOperacaoDesempate(a: ComandaOperacao, b: ComandaOperacao): number {
  if (a.tipo === 'MESA' && b.tipo !== 'MESA') return -1;
  if (a.tipo !== 'MESA' && b.tipo === 'MESA') return 1;

  if (a.tipo === 'MESA' && b.tipo === 'MESA') {
    const numeroA = numeroMesa(a.identificador);
    const numeroB = numeroMesa(b.identificador);
    if (numeroA != null && numeroB != null && numeroA !== numeroB) return numeroA < numeroB ? -1 : 1;
    if (numeroA != null && numeroB == null) return -1;
    if (numeroA == null && numeroB != null) return 1;
  }

  const porIdentificador = rotuloComanda(a).localeCompare(rotuloComanda(b), 'pt-BR', {
    numeric: true,
    sensitivity: 'base',
  });
  if (porIdentificador !== 0) return porIdentificador;
  return (a.numero ?? 0) - (b.numero ?? 0);
}

export function ordenarComandasParaOperacao(comandas: ComandaOperacao[]): ComandaOperacao[] {
  return [...comandas].sort(compararComandasOperacaoDesempate);
}

/** Timestamp do pedido mais recente da comanda (0 se não houver pedidos). */
export function ultimoPedidoEm(comanda: Pick<ComandaOperacao, 'pedidos'>): number {
  let max = 0;
  for (const pedido of comanda.pedidos) {
    const ts = Date.parse(pedido.createdAt);
    if (Number.isFinite(ts) && ts > max) max = ts;
  }
  return max;
}

/**
 * Lista de abertas (sem grade física de mesas): Servir primeiro, depois
 * consumo recente (último pedido), com o desempate operacional atual.
 */
export function ordenarComandasAbertasOperacao(
  comandas: ComandaOperacao[],
  precisaAtendimento: (comandaId: string) => boolean,
): ComandaOperacao[] {
  return [...comandas].sort((a, b) => {
    const pendenteA = precisaAtendimento(a.id) ? 1 : 0;
    const pendenteB = precisaAtendimento(b.id) ? 1 : 0;
    if (pendenteA !== pendenteB) return pendenteB - pendenteA;

    const ultimoA = ultimoPedidoEm(a);
    const ultimoB = ultimoPedidoEm(b);
    if (ultimoA !== ultimoB) return ultimoB - ultimoA;

    return compararComandasOperacaoDesempate(a, b);
  });
}

export function totalItensComanda(comanda: Pick<ComandaOperacao, 'pedidos'>): number {
  return comanda.pedidos
    .filter((pedido) => !pedidoCanceladoIntegralmente(pedido))
    .reduce((soma, pedido) => soma + pedido.itens
      .filter((item) => !item.cancelamentoPendenteEm && !item.canceladoEm)
      .reduce((acc, item) => acc + item.quantidade, 0), 0);
}

const STATUS_COZINHA_PENDENTE: StatusPedido[] = ['RECEBIDO', 'EM_PREPARO', 'PRONTO'];

export function pedidoVaiParaCozinha(itens: Array<{ exigePreparo: boolean }>): boolean {
  return itens.some((item) => item.exigePreparo);
}

/** CANCELADO também pode significar que só foi cancelado o último item de preparo. */
export function pedidoCanceladoIntegralmente(pedido: Pick<PedidoOperacao, 'status' | 'itens'>): boolean {
  if (pedido.status === 'CANCELAMENTO_PENDENTE') return true;
  if (pedido.status !== 'CANCELADO') return false;
  if (pedido.itens.some((item) => item.exigePreparo && item.cancelamentoPendenteEm && !item.canceladoEm)) return true;
  const cancelouPreparoIndividualmente = pedido.itens.some((item) =>
    item.exigePreparo && item.canceladoEm,
  );
  const aindaHaItemAtivo = pedido.itens.some((item) => !item.cancelamentoPendenteEm && !item.canceladoEm);
  return !cancelouPreparoIndividualmente || !aindaHaItemAtivo;
}

/** Oculta somente rodadas vazias ou integralmente canceladas; pendências de confirmação continuam visíveis. */
export function pedidoVisivelNaComanda(pedido: PedidoOperacao): boolean {
  if (pedido.itens.length === 0) return false;
  if (pedido.itens.every((item) => Boolean(item.canceladoEm))) {
    return pedido.itens.some((item) => (item.cancelamentosEntregue?.length ?? 0) > 0);
  }
  return pedido.status !== 'CANCELADO' || !pedidoCanceladoIntegralmente(pedido);
}

/** Itens cancelados não entram na exibição de valores confirmados. */
export function pedidoConfirmadoNaComanda(pedido: PedidoOperacao): boolean {
  return pedido.status === 'ENTREGUE' || (!pedidoVaiParaCozinha(pedido.itens) && pedido.status !== 'CANCELADO' && pedido.status !== 'CANCELAMENTO_PENDENTE');
}

export function itemConfirmadoNaComanda(pedido: PedidoOperacao, item: ItemPedido): boolean {
  if (pedidoCanceladoIntegralmente(pedido)) return false;
  if (item.cancelamentoPendenteEm || item.canceladoEm) return false;
  if (item.exigePreparo && pedido.status === 'CANCELADO') return false;
  return pedido.status === 'ENTREGUE' || !item.exigePreparo;
}

/** Sem `estacao`, considera qualquer fila de preparo. */
export function temPedidoCozinhaPendente(comanda: Pick<ComandaOperacao, 'pedidos'>, estacao?: EstacaoPreparo): boolean {
  return comanda.pedidos.some(
    (pedido) =>
      pedido.itens.some((item) => item.exigePreparo && (!estacao || estacaoDoItemPedido(item) === estacao)
        && !item.cancelamentoPendenteEm && !item.canceladoEm) &&
      STATUS_COZINHA_PENDENTE.includes(pedido.status),
  );
}

export function estacaoDoItemPedido(item: { estacaoPreparo?: EstacaoPreparo | null }): EstacaoPreparo {
  return item.estacaoPreparo === 'BAR' ? 'BAR' : 'COZINHA';
}

/** Estação do pedido (um pedido nunca mistura Cozinha e Bar); null quando é só balcão. */
export function estacaoDoPedido(pedido: Pick<PedidoOperacao, 'itens'>): EstacaoPreparo | null {
  const item = pedido.itens.find((linha) => linha.exigePreparo);
  return item ? estacaoDoItemPedido(item) : null;
}

export function cobrancaAoLancarDoContexto(contexto: { kitchenItemsChargeAtLaunch: boolean; barItemsChargeAtLaunch: boolean }): CobrancaAoLancar {
  return { cozinha: contexto.kitchenItemsChargeAtLaunch, bar: contexto.barItemsChargeAtLaunch };
}

/** Cada estação decide se a comanda fecha com pedidos dela ainda na fila. */
export function estacaoBloqueiaFechamentoComanda(
  comanda: Pick<ComandaOperacao, 'pedidos'>,
  contexto: {
    kitchenItemsChargeAtLaunch: boolean;
    allowCloseComandaWithPendingKitchenOrders: boolean;
    barItemsChargeAtLaunch: boolean;
    allowCloseComandaWithPendingBarOrders: boolean;
  },
): EstacaoPreparo | null {
  const liberaCozinha = contexto.allowCloseComandaWithPendingKitchenOrders && contexto.kitchenItemsChargeAtLaunch;
  const liberaBar = contexto.allowCloseComandaWithPendingBarOrders && contexto.barItemsChargeAtLaunch;
  if (!liberaCozinha && temPedidoCozinhaPendente(comanda, 'COZINHA')) return 'COZINHA';
  if (!liberaBar && temPedidoCozinhaPendente(comanda, 'BAR')) return 'BAR';
  return null;
}

export function rotuloStatusPedido(status: StatusPedido): string {
  switch (status) {
    // RECEBIDO = pedido na fila da cozinha; preparo só começa em EM_PREPARO ("Iniciar").
    case 'RECEBIDO':
      return 'Na fila';
    case 'EM_PREPARO':
      return 'Preparando';
    case 'PRONTO':
      return 'Pronto para entregar';
    case 'ENTREGUE':
      return 'Entregue';
    case 'CANCELAMENTO_PENDENTE':
      return 'Cancelamento solicitado';
    case 'CANCELADO':
      return 'Cancelado';
  }
}

/** Ordem das seções do resumo na Cozinha/Bar TV (somente status visíveis na fila). */
export const STATUS_RESUMO_COZINHA_TV: StatusPedido[] = [
  'RECEBIDO',
  'EM_PREPARO',
  'PRONTO',
  'CANCELAMENTO_PENDENTE',
];

const ROTULO_RESUMO_COZINHA_TV: Partial<Record<StatusPedido, string>> = {
  RECEBIDO: 'Na fila',
  EM_PREPARO: 'Preparando',
  PRONTO: 'Pronto',
  CANCELAMENTO_PENDENTE: 'Cancelamento solicitado',
};

export type ProdutoResumoCozinhaTv = {
  nome: string;
  quantidade: number;
};

export type SecaoResumoCozinhaTv = {
  status: StatusPedido;
  label: string;
  totalItens: number;
  produtos: ProdutoResumoCozinhaTv[];
};

/** Consolida quantidades por nome de produto (resumo da TV). */
export function consolidarProdutosCozinhaTv(
  pedidos: Array<Pick<PedidoCozinha, 'itens'>>,
): ProdutoResumoCozinhaTv[] {
  const mapa = new Map<string, number>();
  for (const pedido of pedidos) {
    for (const item of pedido.itens) {
      const nome = item.nome.trim() || 'Item';
      mapa.set(nome, (mapa.get(nome) ?? 0) + item.quantidade);
    }
  }
  return [...mapa.entries()]
    .map(([nome, quantidade]) => ({ nome, quantidade }))
    .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR', { sensitivity: 'base' }));
}

/** Agrupa a fila da TV por status com produtos consolidados; omite seções vazias. */
export function agruparPedidosCozinhaPorStatus(pedidos: PedidoCozinha[]): SecaoResumoCozinhaTv[] {
  return STATUS_RESUMO_COZINHA_TV.flatMap((status) => {
    const doStatus = pedidos.filter((pedido) => pedido.status === status);
    if (doStatus.length === 0) return [];
    const produtos = consolidarProdutosCozinhaTv(doStatus);
    const totalItens = produtos.reduce((total, produto) => total + produto.quantidade, 0);
    return [
      {
        status,
        label: ROTULO_RESUMO_COZINHA_TV[status] ?? rotuloStatusPedido(status),
        totalItens,
        produtos,
      },
    ];
  });
}

/** Status operacional por item: balcão e cozinha usam o mesmo vocabulário (Entregue). */
export function rotuloStatusItemPedido(
  pedido: Pick<PedidoOperacao, 'status'>,
  item: Pick<ItemPedido, 'exigePreparo' | 'balcaoAtendidoEm' | 'cancelamentoPendenteEm' | 'canceladoEm'>,
): string {
  if (item.canceladoEm) return 'Cancelado';
  if (item.cancelamentoPendenteEm) return 'Cancelamento solicitado';
  if (!item.exigePreparo) {
    if (item.balcaoAtendidoEm || pedido.status === 'ENTREGUE') return 'Entregue';
    return 'Solicitado';
  }
  return rotuloStatusPedido(pedido.status);
}

/**
 * Rótulo do cabeçalho do pedido. Com vários itens de status distintos, usa Parcial
 * para não mascarar latões entregues com a fila da porção.
 */
export function rotuloStatusPedidoResumo(pedido: PedidoOperacao): string {
  const ativos = pedido.itens.filter((item) => !item.canceladoEm);
  if (ativos.length === 0) return rotuloStatusPedido(pedido.status);
  const rotulos = ativos.map((item) => rotuloStatusItemPedido(pedido, item));
  if (ativos.length === 1) return rotulos[0]!;
  const unicos = new Set(rotulos);
  if (unicos.size === 1) return rotulos[0]!;
  return 'Parcial';
}

/** Comandas fechadas a partir da abertura do turno de caixa (praia de dia, rua à noite). */
export function comandasFechadasNoTurno(comandas: ComandaOperacao[], abertoEm: string): ComandaOperacao[] {
  const inicio = new Date(abertoEm).getTime();
  return comandas.filter(
    (comanda) => comanda.fechadaEm != null && new Date(comanda.fechadaEm).getTime() >= inicio,
  );
}

export const RESUMO_TURNO_VAZIO = {
  comandasAbertas: 0,
  comandasFechadas: 0,
  vendasAvulsas: 0,
  receitaAvulsa: 0,
  valorAberto: 0,
  valorFechado: 0,
} as const;

/** Data operacional (America/Sao_Paulo) para filtros da API. */
export function diaOperacionalQuery(referencia = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(referencia);
}

export interface FecharGrupoOperacaoResponse {
  comandas: ComandaOperacao[];
  canceladas: ComandaOperacao[];
  totalGrupo: number;
}

export type StatusCaixa = 'ABERTO' | 'FECHADO';
export type TipoMovimentoCaixa = 'SANGRIA' | 'SUPRIMENTO';

export interface MovimentoCaixa {
  id: string;
  tipo: TipoMovimentoCaixa;
  valor: number;
  observacao: string | null;
  registradoPorId: string;
  correcaoDeId: string | null;
  naturezaCorrecao: 'ESTORNO' | 'SUBSTITUICAO' | null;
  motivoCorrecao: string | null;
  autorizadoPorId: string | null;
  solicitadoPorId: string | null;
  corrigidoEm: string | null;
  createdAt: string;
}

export interface ResumoCaixa {
  id: string;
  pontoVendaId: string;
  trailerId?: string | null;
  ocorrenciaId?: string | null;
  ocorrencia?: {
    id: string;
    nome: string;
    data: string;
    status: 'PROGRAMADA' | 'ABERTA' | 'FECHADA' | 'CANCELADA';
    agenda: { nome: string; frequencia: 'SEMANAL'; diaSemana: number } | null;
  } | null;
  diaOperacional: string;
  status: StatusCaixa;
  trocoInicial: number;
  abertoPorId: string;
  abertoEm: string;
  fechadoPorId: string | null;
  fechadoEm: string | null;
  tipoEncerramento: 'FINANCEIRO' | 'ADMINISTRATIVO' | null;
  observacaoFechamento: string | null;
  pendente: number;
  gaveta: {
    trocoInicial: number;
    entradasDinheiro: number;
    suprimentos: number;
    sangrias: number;
    esperadoDinheiro: number;
  };
  esperado: {
    dinheiro: number;
    pix: number;
    cartaoDebito: number;
    cartaoCredito: number;
    totalVendas: number;
  };
  contado: {
    dinheiro: number;
    pix: number;
    cartaoDebito: number;
    cartaoCredito: number;
  } | null;
  diferencas: {
    dinheiro: number;
    pix: number;
    cartaoDebito: number;
    cartaoCredito: number;
  } | null;
  movimentos: MovimentoCaixa[];
}

export interface RelatorioTurnoCaixa {
  caixa: ResumoCaixa;
  pontoNome: string;
  abertoPorNome: string;
  fechadoPorNome: string | null;
  dadosFinanceirosDisponiveis: boolean;
  /** Administrative closure: values come from explicit links, without physical count. */
  conferenciaFisicaPendente?: boolean;
  comandasAtendidas: number | null;
  /** Total of closed CAIXA records in the report scope, including AVULSA. */
  registrosVenda?: number | null;
  /** Closed records with a persisted session realization link. */
  comandasComVinculoSessao?: number | null;
  /** Historical candidates with matching point/day/time but no session link. */
  historicasSemVinculo?: number | null;
  comandasCanceladas?: number | null;
  vendasTotal: number | null;
  totalRecebido: number | null;
  vendasAvulsas: number | null;
  itensVendidos: number | null;
  porProduto: Array<{
    produtoId: string;
    nome: string;
    categoria: string;
    volumeMl: number;
    quantidade: number;
    receita: number;
    percentual: number;
  }>;
  /** Quantidade e receita só do adicional do opcional (ex.: Jantinha no churrasquinho). */
  porOpcional?: Array<{
    opcionalId: string;
    nome: string;
    quantidade: number;
    receita: number;
    percentual: number;
  }>;
  contasReceber: Array<{
    contaReceberId: string;
    comandaNumero: number | null;
    identificador: string | null;
    clienteNome: string;
    valorOriginal: number;
    recebido: number;
    saldo: number;
    recebimentos: Array<{
      forma: string;
      valor: number;
      pagoEm: string;
      nesteTurno: boolean;
    }>;
  }>;
  fiadoVendido?: number | null;
  fiadoQuitadoNoTurno?: number | null;
  fiadoQuitadoDepois?: number | null;
  contasPendentes: Array<{
    contaReceberId: string;
    comandaNumero: number | null;
    identificador: string | null;
    clienteNome: string;
    valorOriginal: number;
    recebido: number;
    saldo: number;
  }>;
  totalPendente: number | null;
  topClientes: Array<{
    clienteId: string;
    nome: string;
    comandas: number;
    consumo: number;
  }>;
  ticketMedio: number | null;
  duracaoMinutos: number | null;
  receitaPorHora: number | null;
}

export interface ComandasTurnoPage {
  dados: Array<ComandaOperacao & { vinculoSessao: 'CONFIRMADO' | 'NAO_COMPROVADO' }>;
  filtroAtivo: 'TODOS' | 'COMANDAS' | 'AVULSAS' | 'CANCELADAS';
  escopo: {
    totalRegistros: number;
    registrosDeVenda: number;
    comandas: number;
    vendasAvulsas: number;
    comandasCanceladas: number;
    vinculoConfirmado: number;
    semVinculoConfiavel: number;
    criterio: string;
  };
  paginacao: { pagina: number; tamanhoPagina: number; totalFiltrado: number; paginas: number; de: number; ate: number };
}

export interface RecebimentoDividaAnteriorTurno {
  comanda: {
    id: string;
    tipo: TipoComanda;
    numero: number | null;
    identificador: string | null;
    cliente: { id: string; nome: string } | null;
    sessaoOrigemId: string | null;
    fechadaEm: string | null;
    total: number;
  };
  pagamentos: Array<{ id: string; forma: string; valor: number; pagoEm: string }>;
  recebidoNesteTurno: number;
}

export function formatTurnoTitulo(abertoEm: string, fechadoEm: string): string {
  const d = new Date(fechadoEm);
  const data = d.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' });
  const fmt = (iso: string) =>
    new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  return `${data} · ${fmt(abertoEm)} – ${fmt(fechadoEm)}`;
}

export function formatDuracaoTurnoMinutos(minutos: number): string {
  if (minutos < 60) return `${minutos} min`;
  const horas = Math.floor(minutos / 60);
  const resto = minutos % 60;
  if (resto === 0) return `${horas}h`;
  return `${horas}h ${String(resto).padStart(2, '0')}min`;
}

export function pluralComandasOperacao(qtd: number): string {
  return qtd === 1 ? '1 comanda' : `${qtd} comandas`;
}

export interface CaixaResposta {
  sessao: ResumoCaixa | null;
  comandasAbertas?: number;
  /** Pedidos RECEBIDO/EM_PREPARO/PRONTO (e cancelamento pendente) ainda na fila. */
  pedidosCozinhaPendentes?: number;
  diaOperacional?: string;
  valoresRestritos?: boolean;
}

export type TipoSaidaEstoque = 'PERDA' | 'CORTESIA' | 'CONSUMO_INTERNO';

export interface SaldoEstoque {
  produtoId: string;
  nome: string;
  categoria: string | null;
  quantidade: number;
  estoqueMinimo: number | null;
  unidadeEstoque: 'L' | 'un';
  statusEstoque: StatusEstoque;
}

export type StatusEstoque = 'NORMAL' | 'LOW' | 'OUT_OF_STOCK';

export function classificarEstoque(quantidade: number, estoqueMinimo: number | null): StatusEstoque {
  if (quantidade <= 0) return 'OUT_OF_STOCK';
  if (estoqueMinimo !== null && quantidade <= estoqueMinimo) return 'LOW';
  return 'NORMAL';
}

/** Mapa produtoId → saldo disponível no ponto de venda. */
export function mapSaldosEstoque(itens: SaldoEstoque[]): Map<string, SaldoEstoque> {
  return new Map(itens.map((item) => [item.produtoId, item]));
}

/** Máximo que ainda pode entrar no carrinho desta rodada. null = sem controle de estoque. */
export function limiteEstoqueCarrinho(
  produto: Pick<ProdutoOperacao, 'id' | 'controlaEstoque'>,
  saldos: Map<string, SaldoEstoque> | undefined,
  moduloControlaEstoque: boolean,
): number | null {
  if (!moduloControlaEstoque || !produto.controlaEstoque || !saldos) return null;
  return Math.max(0, saldos.get(produto.id)?.quantidade ?? 0);
}

/** Unidades ainda selecionáveis no modal, descontando o que já está no carrinho. */
export function limiteQuantidadeProdutoNoCarrinho(
  produto: Pick<ProdutoOperacao, 'id' | 'controlaEstoque'>,
  saldos: Map<string, SaldoEstoque> | undefined,
  moduloControlaEstoque: boolean,
  quantidadeNoCarrinho = 0,
): number | null {
  if (!moduloControlaEstoque || !produto.controlaEstoque) return null;
  const saldo = saldos?.get(produto.id);
  if (!saldo) return 0;
  return Math.max(0, Math.floor(saldo.quantidade - quantidadeNoCarrinho + 1e-9));
}

export function podeIncrementarQuantidadeProduto(
  quantidade: number,
  limite: number | null,
): boolean {
  return limite === null || quantidade < limite;
}

export function podeIncrementarLinhaCarrinho(
  produto: Pick<ProdutoOperacao, 'id' | 'controlaEstoque'>,
  quantidadeAtual: number,
  saldos: Map<string, SaldoEstoque> | undefined,
  moduloControlaEstoque: boolean,
  consumoChope?: { volumeMl: number; quantidadeAdicionar?: number; litrosJaNoCarrinho: number },
): boolean {
  const limite = limiteEstoqueCarrinho(produto, saldos, moduloControlaEstoque);
  if (limite === null) return true;
  const saldo = saldos?.get(produto.id);
  if (saldo?.unidadeEstoque === 'L') {
    if (!consumoChope || consumoChope.volumeMl <= 0) return false;
    const consumoNovo = consumoChope.litrosJaNoCarrinho + consumoChope.volumeMl * (consumoChope.quantidadeAdicionar ?? 1) / 1000;
    return consumoNovo <= saldo.quantidade + 1e-9;
  }
  return quantidadeAtual < limite;
}

/** Item ja lancado na comanda: o estoque ja foi baixado, so precisa de saldo livre para subir. */
export function podeIncrementarItemComanda(
  produto: Pick<ProdutoOperacao, 'id' | 'controlaEstoque'> | undefined,
  saldos: Map<string, SaldoEstoque> | undefined,
  moduloControlaEstoque: boolean,
  volumeMl?: number,
): boolean {
  if (!produto) return true;
  if (!moduloControlaEstoque || !produto.controlaEstoque || !saldos) return true;
  const saldo = saldos.get(produto.id);
  if (!saldo) return false;
  return saldo.unidadeEstoque === 'L' ? saldo.quantidade >= (volumeMl ?? 0) / 1000 : saldo.quantidade > 0;
}

export function podeEditarItemComanda(
  comanda: Pick<ComandaOperacao, 'status'>,
  pedido: Pick<PedidoOperacao, 'status' | 'itens'>,
  item?: Pick<ItemPedido, 'exigePreparo' | 'cancelamentoPendenteEm' | 'canceladoEm'>,
): boolean {
  if (comanda.status !== 'ABERTA' || pedidoCanceladoIntegralmente(pedido)) return false;
  if (item && (item.cancelamentoPendenteEm || item.canceladoEm || (item.exigePreparo && pedido.status === 'CANCELADO'))) return false;
  if (pedido.status === 'CANCELADO' && !item) return false;
  return item ? !item.exigePreparo || pedido.status === 'ENTREGUE' : !pedidoVaiParaCozinha(pedido.itens) || pedido.status === 'ENTREGUE';
}

/** Quantidade pode ser corrigida enquanto o pedido está em andamento, nunca após a entrega. */
export function podeAlterarQuantidadeItemComanda(
  comanda: Pick<ComandaOperacao, 'status'>,
  pedido: Pick<PedidoOperacao, 'status' | 'itens'>,
  item?: Pick<ItemPedido, 'exigePreparo' | 'cancelamentoPendenteEm' | 'canceladoEm'>,
): boolean {
  return pedido.status !== 'ENTREGUE' && podeEditarItemComanda(comanda, pedido, item);
}

export interface TapTurno {
  id: string;
  numero: number;
  nome?: string | null;
  trailerId?: string | null;
  ativo: boolean;
  chopeAtual: {
    id: string;
    nome: string;
    ativo: boolean;
    tipo: 'BEBIDA' | 'COMIDA';
    categoria?: string | null;
    formato?: 'CHOPE' | 'LATA' | 'LONGNECK' | 'GARRAFA' | 'OUTRO' | null;
    precos: Array<{ volumeMl: number; preco: number | string }>;
  } | null;
  chopeCadastro: TapTurno['chopeAtual'];
  temMontagemAtiva: boolean;
}

export interface TapsTurnoResposta {
  pontoVendaId?: string;
  sessaoCaixaId?: string;
  trailerId?: string | null;
  taps: TapTurno[];
}

export function totalPendenteComanda(
  comanda: Pick<ComandaOperacao, 'pedidos'>,
  cobrancaAoLancar: boolean | CobrancaAoLancar = false,
  estacao?: EstacaoPreparo,
): number {
  return comanda.pedidos
    .filter((pedido) => pedido.status !== 'ENTREGUE' && pedido.status !== 'CANCELADO' && pedido.status !== 'CANCELAMENTO_PENDENTE')
    .reduce((total, pedido) => total + pedido.itens
      .filter((item) => item.exigePreparo && !itemCobradoAoLancar(item, cobrancaAoLancar)
        && (!estacao || estacaoDoItemPedido(item) === estacao)
        && !item.cancelamentoPendenteEm && !item.canceladoEm)
      .reduce((subtotal, item) => subtotal + item.subtotal, 0), 0);
}

export interface LinhaResumoConta {
  chave: string;
  nome: string;
  quantidade: number;
  total: number;
  precoMedio: number;
}

/** "Pilsen 300 ml": o volume só aparece no chope; os outros produtos gravam 0 ou 1. */
export function nomeComVolume(item: { nome: string | null; volumeMl?: number | null }): string {
  const nome = item.nome?.trim() || 'Item';
  return (item.volumeMl ?? 0) > 1 ? `${nome} ${item.volumeMl} ml` : nome;
}

/** Consolida preços históricos lançados, sem incluir pedidos cancelados. */
export function resumirItensComanda(
  comanda: ComandaOperacao,
  cobrancaAoLancar: boolean | CobrancaAoLancar = false,
): LinhaResumoConta[] {
  const agrupados = new Map<string, { nome: string; quantidade: number; totalCentavos: number }>();

  for (const pedido of comanda.pedidos) {
    if (pedidoCanceladoIntegralmente(pedido)) continue;

    for (const item of pedido.itens) {
      if (item.cancelamentoPendenteEm || item.canceladoEm) continue;
      if (!itemCobradoAoLancar(item, cobrancaAoLancar) && pedido.status !== 'ENTREGUE') continue;
      const nome = nomeComVolume(item);
      const chave = `${item.produtoId || item.nome.trim().toLocaleLowerCase('pt-BR')}${item.volumeMl > 1 ? `:${item.volumeMl}` : ''}`;
      const existente = agrupados.get(chave) ?? {
        nome,
        quantidade: 0,
        totalCentavos: 0,
      };
      const totalCentavos = Math.round(item.subtotal * 100);
      existente.quantidade += item.quantidade;
      existente.totalCentavos += Number.isFinite(totalCentavos)
        ? totalCentavos
        : Math.round(item.precoUnit * 100) * item.quantidade;
      agrupados.set(chave, existente);
    }
  }

  return [...agrupados.entries()]
    .map(([chave, item]) => ({
      chave,
      nome: item.nome,
      quantidade: item.quantidade,
      total: item.totalCentavos / 100,
      precoMedio: item.quantidade > 0 ? item.totalCentavos / item.quantidade / 100 : 0,
    }))
    .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR', { sensitivity: 'base' }));
}

export function podeRemoverItemComanda(
  comanda: Pick<ComandaOperacao, 'status'>,
  pedido: Pick<PedidoOperacao, 'status' | 'itens'>,
  item?: Pick<ItemPedido, 'exigePreparo' | 'cancelamentoPendenteEm' | 'canceladoEm'>,
): boolean {
  if (comanda.status !== 'ABERTA' || pedidoCanceladoIntegralmente(pedido)) return false;
  if (item && (item.cancelamentoPendenteEm || item.canceladoEm || (item.exigePreparo && pedido.status === 'CANCELADO'))) return false;
  return pedido.status !== 'CANCELADO' || Boolean(item && !item.exigePreparo);
}

export const TIPOS_SAIDA_ESTOQUE: Array<{ valor: TipoSaidaEstoque; label: string }> = [
  { valor: 'PERDA', label: 'Perda' },
  { valor: 'CORTESIA', label: 'Cortesia' },
  { valor: 'CONSUMO_INTERNO', label: 'Consumo interno' },
];

export interface OperacaoDashboard {
  periodo: {
    tipo?: 'mes' | 'periodo';
    ano: number;
    mes: number;
    label: string;
    de?: string;
    ate?: string;
  };
  resumo: {
    receitaTotal: number;
    totalRecebido: number;
    historicoSemAtribuicao: { count: number; total: number; byForm: Array<{ forma: string; valor: number }> };
    totalPendente: number;
    pendentePeriodo?: number;
    comandasAtendidas: number;
    vendasAvulsas: number;
    receitaAvulsa: number;
    ticketMedio: number;
    itensVendidos: number;
    combosVendidos: number;
    receitaCombo: number;
    percentualReceitaCombo: number;
    receitaOpcionais: number;
    unidadesOpcionais: number;
    percentualReceitaOpcionais: number;
    turnosCaixa: number;
    variacaoReceitaMesAnterior: number | null;
  };
  evolucaoSemanal: Array<{ semana: number; label: string; receita: number; comandas: number }>;
  porPagamento: Array<{ forma: string; valor: number; percentual: number }>;
  porProduto: Array<{
    produtoId: string;
    nome: string;
    quantidade: number;
    receita: number;
    percentual: number;
    quantidadeSolta: number;
    receitaSolta: number;
    quantidadeEmCombo: number;
    receitaEmCombo: number;
  }>;
  porCombo: Array<{
    comboProdutoId: string;
    nome: string;
    quantidade: number;
    receita: number;
    percentual: number;
  }>;
  porOpcional: Array<{
    opcionalId: string;
    nome: string;
    quantidade: number;
    receita: number;
    percentual: number;
  }>;
  porFuncionario: Array<{
    usuarioId: string | null;
    nome: string;
    comandas: number;
    receita: number;
  }>;
  turnosRecentes: Array<{
    sessaoId: string;
    pontoVendaId: string;
    pontoNome: string;
    diaOperacional: string;
    turnoDoDia: number;
    turnosNoDia: number;
    abertoPorNome: string;
    abertoEm: string;
    fechadoEm: string;
    receitaTotal: number;
    totalRecebido: number;
    fiadoQuitadoDepois?: number;
    comandasAtendidas: number;
    vendasAvulsas: number;
    receitaAvulsa: number;
    ticketMedio: number;
    duracaoHoras: number;
    receitaPorHora: number;
  }>;
  comparativoPontos: Array<{
    pontoVendaId: string;
    nome: string;
    turnos: number;
    receitaTotal: number;
    mediaPorTurno: number;
    ticketMedio: number;
    comandasAtendidas: number;
    vendasAvulsas: number;
  }>;
  receitaAnual: Array<{ mes: number; label: string; receita: number; comandas: number }>;
  anoVigente: number;
}

/** TAP-189 — aba Produtos do Quadro. */
export interface OperacaoDashboardProdutoListaItem {
  produtoId: string;
  nome: string;
  quantidadeVendida: number;
  receita: number;
  entradas: number;
  saidasVenda: number;
  outros: number;
  ajustes: number;
  saldoAtual: number | null;
}

export interface OperacaoDashboardProdutosLista {
  periodo: { tipo: 'mes' | 'periodo'; label: string; ano?: number; mes?: number; de?: string; ate?: string };
  controlaEstoque: boolean;
  pontoVendaId: string | null;
  escopoEstoque: 'ponto' | 'todas_unidades';
  produtos: OperacaoDashboardProdutoListaItem[];
}

export interface OperacaoDashboardProdutoDetalhe {
  periodo: { tipo: 'mes' | 'periodo'; label: string; ano?: number; mes?: number; de?: string; ate?: string };
  controlaEstoque: boolean;
  pontoVendaId: string | null;
  escopoEstoque: 'ponto' | 'todas_unidades';
  produto: { id: string; nome: string };
  /** True when some qty/revenue on this product came from optionals linked to its stock. */
  vendaViaOpcional?: boolean;
  totais: {
    quantidadeVendida: number;
    receita: number;
    entradas: number;
    saidasVenda: number;
    estornos: number;
    outros: number;
    ajustes: number;
    saldoAtual: number | null;
  };
  dias: Array<{
    dia: string;
    label: string;
    quantidadeVendida: number;
    receita: number;
    entradas: number;
    saidasVenda: number;
    estornos: number;
    outros: number;
    ajustes: number;
    deltaEstoque: number;
    movimentos: Array<{
      id: string;
      tipo: string;
      quantidade: number;
      createdAt: string;
      observacao: string | null;
      pontoVendaId: string;
      registradoPorNome?: string | null;
    }>;
  }>;
}

/** TAP-232: o que falta pagar na comanda (respostas antigas sem `falta` = total). */
export function faltaPagarComanda(comanda: Pick<ComandaOperacao, 'total' | 'falta'>): number {
  return comanda.falta ?? comanda.total;
}

export interface ItemPagavel {
  id: string;
  nome: string;
  precoUnit: number;
  /** Unidades que ainda não foram pagas. */
  disponivel: number;
  quantidadePaga: number;
}

/**
 * TAP-232: itens que podem ser pagos com a comanda aberta — os que já entraram na
 * conta (entregues ou cobrados ao lançar), ativos e com unidade ainda não paga.
 * O servidor confere de novo; isto só monta a lista da tela.
 */
export function itensPagaveisDaComanda(
  comanda: Pick<ComandaOperacao, 'pedidos'>,
  cobrancaAoLancar: boolean | CobrancaAoLancar = false,
): ItemPagavel[] {
  return comanda.pedidos
    .filter((pedido) => pedido.status !== 'CANCELADO' && pedido.status !== 'CANCELAMENTO_PENDENTE')
    .flatMap((pedido) => pedido.itens
      .filter((item) => !item.cancelamentoPendenteEm && !item.canceladoEm)
      .filter((item) => pedido.status === 'ENTREGUE' || itemCobradoAoLancar(item, cobrancaAoLancar))
      .map((item) => ({
        id: item.id,
        nome: nomeComVolume(item),
        precoUnit: item.precoUnit,
        quantidadePaga: item.quantidadePaga ?? 0,
        disponivel: item.quantidade - (item.quantidadePaga ?? 0),
      })))
    .filter((item) => item.disponivel > 0 && item.precoUnit > 0);
}

/** Valor da seleção de itens a pagar, somado em centavos. */
export function valorSelecaoPagamento(
  selecao: Record<string, number>,
  itens: Array<Pick<ItemPagavel, 'id' | 'precoUnit'>>,
): number {
  const centavos = itens.reduce((soma, item) => soma + Math.round(item.precoUnit * 100) * (selecao[item.id] ?? 0), 0);
  return centavos / 100;
}

/** TAP-233: o que o cliente da comanda ainda deve de outras comandas. */
export interface PendenciasCliente {
  quantidade: number;
  saldo: number;
  contas: Array<{ id: string; comandaNumero: number | null; diaOperacional: string | null; saldo: number }>;
}

/** Texto do aviso da comanda: "Este cliente deve R$ 45,00 de 2 contas anteriores". */
export function avisoPendenciasCliente(pendencias: PendenciasCliente | undefined, formatar: (valor: number) => string): string | null {
  if (!pendencias || pendencias.quantidade <= 0 || pendencias.saldo <= 0) return null;
  const contas = pendencias.quantidade === 1 ? '1 conta anterior' : `${pendencias.quantidade} contas anteriores`;
  return `Este cliente deve ${formatar(pendencias.saldo)} de ${contas}`;
}
