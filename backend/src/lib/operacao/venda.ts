import { createHash, randomUUID } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { getZonedParts } from '../event-datetime.js';
import { toNumber } from '../utils.js';
import { DomainError } from '../domain-error.js';
import { centavos, reais, totalEmCentavos } from '../dinheiro.js';
import { registrarHistoricoStatusPedido } from './cozinha.js';
import { kitchenService } from '../../services/kitchen-service.js';
import { isBebidaChopeOperacao } from '../produto-utils.js';

import { cardapioProdutoVolumeKey, mapPrecosCardapioOperacao } from '../cardapio-preco.js';
import { operacaoUsaCardapio } from '../cardapio-toggle.js';
import { assertProdutoNoCardapioTurno } from './sessao-cardapio.js';
import { resolverOpcionais, type OpcionalSelecionadoInput, type OpcionalResolvido } from '../produto-opcionais.js';
import { resolverEscolhasCombo, type EscolhaComboInput } from './combo.js';
import { CanonicalPdvConfigurationError } from '../canonical-pdv-operational-config.js';
import {
  estacaoDoItem,
  itemCobradoAoLancar,
  itemVaiParaEstacao,
  type CobrancaAoLancar,
  type EstacaoPreparo,
} from './estacao-preparo.js';

/**
 * Erro de regra de venda. É um DomainError (TAP-230): o tratador central faz o Fastify responder 400 com a
 * mensagem pronta para o operador, em vez de registrar falha do servidor.
 */
export class VendaInvalidaError extends DomainError {
  constructor(message: string, code = 'VENDA_INVALIDA') {
    super(code, 400, message);
  }
}

/** Vendas concorrentes serializam no advisory lock do pedido; defaults do Prisma estouram antes. */
export const CAIXA_VENDA_TX = { maxWait: 15_000, timeout: 20_000 } as const;

/**
 * Dia da operacao no fuso de Brasilia. O operacao costuma virar a meia-noite,
 * entao a data do instante UTC colocaria a mesma noite em dois caixas.
 */
export function diaOperacional(referencia = new Date()): Date {
  const { year, month, day } = getZonedParts(referencia);
  return new Date(Date.UTC(year, month - 1, day));
}

/** Dinheiro em centavos: módulo único em lib/dinheiro.ts (TAP-230); reexportado aqui para quem já importa da venda. */
export { centavos, reais, totalEmCentavos } from '../dinheiro.js';

export interface ItemVendaInput {
  produtoId: string;
  quantidade: number;
  tapId?: string;
  volumeMl?: number;
  paraViagem?: boolean;
  observacao?: string;
  opcionais?: OpcionalSelecionadoInput[];
  escolhasCombo?: EscolhaComboInput[];
}

export interface ItemComboResolvido {
  instanciaId: string;
  produtoId: string;
  nome: string;
  grupoNome: string;
}

export interface ItemResolvido {
  produtoId: string;
  tapId: string | null;
  volumeMl: number;
  nome: string;
  precoUnit: number;
  quantidade: number;
  exigePreparo: boolean;
  /** Ausente em chamadas antigas/testes: vale como Cozinha. */
  estacaoPreparo?: EstacaoPreparo;
  prepararEmPedidoSeparado: boolean;
  controlaEstoque: boolean;
  paraViagem: boolean;
  observacao: string | null;
  opcionais: OpcionalResolvido[];
  /** Presente nos componentes de um combo; o combo em si não vira item. */
  combo?: ItemComboResolvido;
}

export type EstacoesAtivas = { temCozinha: boolean; temBar: boolean };

/** `boolean` mantém o contrato anterior, em que só a Cozinha existia. */
function normalizarEstacoes(estacoes: boolean | EstacoesAtivas): EstacoesAtivas {
  return typeof estacoes === 'boolean' ? { temCozinha: estacoes, temBar: false } : estacoes;
}

export function itemVaiParaCozinha(temCozinha: boolean, exigePreparo: boolean): boolean {
  return temCozinha && kitchenService.participates({ exigePreparo }, 'CAIXA');
}

export function itemVaiParaPreparo(
  item: { exigePreparo: boolean; estacaoPreparo?: EstacaoPreparo | null },
  estacoes: boolean | EstacoesAtivas,
): boolean {
  return kitchenService.participates(item, 'CAIXA') && itemVaiParaEstacao(item, normalizarEstacoes(estacoes));
}

type TxClient = Prisma.TransactionClient;

export async function validarChopeDoTurno(
  tx: TxClient,
  sessaoCaixaId: string,
  pontoVendaId: string | null | undefined,
  cervejariaId: string,
  produtos: Array<{ id: string; tipo: Prisma.ProdutoGetPayload<{}>['tipo']; formato: Prisma.ProdutoGetPayload<{}>['formato']; categoria: string | null; precos: Array<{ volumeMl: number }> }>,
  itens: ItemVendaInput[],
  tapsEnabled: boolean,
) {
  for (const linha of itens) {
    const produto = produtos.find((item) => item.id === linha.produtoId)!;
    const chope = isBebidaChopeOperacao(produto);
    if (chope && !tapsEnabled) {
      throw new VendaInvalidaError('A venda de chope por Tap está desativada nas configurações');
    }
    if (!chope) {
      if (linha.tapId || linha.volumeMl) throw new VendaInvalidaError('Tap e volume só podem ser informados para chope');
      continue;
    }
    if (!linha.tapId || !linha.volumeMl) throw new VendaInvalidaError('Selecione o Tap e o volume do chope');
    if (!pontoVendaId) throw new VendaInvalidaError('Este turno não possui PDV vinculado para vender chope');

    const montagem = await tx.tapMontagem.findFirst({
      where: {
        sessaoCaixaId,
        tapId: linha.tapId,
        produtoId: produto.id,
        encerradoEm: null,
        tap: { pontoVendaId, cervejariaId, ativo: true },
      },
      select: { id: true },
    });
    if (!montagem) throw new VendaInvalidaError('Este chope não está montado neste Tap para o turno');
    if (!produto.precos.some((preco) => preco.volumeMl === linha.volumeMl)) {
      throw new VendaInvalidaError('O volume selecionado não possui preço cadastrado para este chope');
    }
  }
}

/**
 * The customer portal does not know the taps: a chope ordered by volume is
 * served from the tap where it is mounted in the open shift.
 */
export async function atribuirTapMontado(
  tx: TxClient,
  sessaoCaixaId: string,
  itens: ItemVendaInput[],
): Promise<ItemVendaInput[]> {
  return Promise.all(itens.map(async (item) => {
    if (item.tapId || !item.volumeMl) return item;
    const montagem = await tx.tapMontagem.findFirst({
      where: { sessaoCaixaId, produtoId: item.produtoId, encerradoEm: null, tap: { ativo: true } },
      orderBy: { tap: { numero: 'asc' } },
      select: { tapId: true },
    });
    if (!montagem) throw new VendaInvalidaError('Este chope não está sendo servido agora');
    return { ...item, tapId: montagem.tapId };
  }));
}

async function itensDoCombo(
  tx: TxClient,
  combo: { id: string; nome: string },
  linha: ItemVendaInput,
  precoEfetivo: number,
  precoCatalogo: number,
  sessaoCaixaId?: string,
): Promise<ItemResolvido[]> {
  if (linha.tapId || linha.volumeMl) throw new VendaInvalidaError('Tap e volume só podem ser informados para chope');
  if (linha.opcionais?.length) throw new VendaInvalidaError('Combos não aceitam opcionais');
  const componentes = await resolverEscolhasCombo(tx, {
    comboProdutoId: combo.id,
    comboNome: combo.nome,
    quantidade: linha.quantidade,
    escolhas: linha.escolhasCombo,
    precoEfetivo,
    precoCatalogo,
    sessaoCaixaId,
  });
  const instanciaId = randomUUID();
  return componentes.map((componente) => ({
    produtoId: componente.produtoId,
    tapId: null,
    volumeMl: 0,
    nome: componente.nome,
    precoUnit: componente.precoUnit,
    quantidade: componente.quantidade,
    exigePreparo: componente.exigePreparo,
    estacaoPreparo: componente.estacaoPreparo,
    // Os componentes de um combo seguem juntos no mesmo pedido da estação.
    prepararEmPedidoSeparado: false,
    controlaEstoque: componente.controlaEstoque,
    paraViagem: linha.paraViagem ?? false,
    observacao: linha.observacao?.trim() || null,
    opcionais: [],
    combo: { instanciaId, produtoId: combo.id, nome: combo.nome, grupoNome: componente.grupoNome },
  }));
}

/**
 * Confere que os produtos sao da empresa e estao ativos, e copia nome e preco
 * para o item. Quantidades repetidas do mesmo produto viram uma linha so.
 * Um combo vira os itens dos produtos escolhidos, com o preço rateado.
 */
export async function resolverItens(
  tx: TxClient,
  cervejariaId: string,
  itens: ItemVendaInput[],
  opts?: { sessaoCaixaId?: string; tapsEnabled?: boolean },
): Promise<ItemResolvido[]> {
  if (itens.length === 0) throw new VendaInvalidaError('Inclua ao menos um item na venda');

  const quantidadePorProduto = new Map<string, number>();
  for (const item of itens) {
    quantidadePorProduto.set(
      item.produtoId,
      (quantidadePorProduto.get(item.produtoId) ?? 0) + item.quantidade,
    );
  }

  const ids = [...quantidadePorProduto.keys()];
  const produtos = await tx.produto.findMany({
    where: { id: { in: ids }, cervejariaId, ativo: true },
    select: {
      id: true, nome: true, tipo: true, formato: true, categoria: true, pontoVendaId: true,
      exigePreparo: true, estacaoPreparo: true, controlaEstoque: true, combo: true,
      prepararEmPedidoSeparado: true,
      precos: { orderBy: { volumeMl: 'asc' } },
    },
  });

  if (produtos.length !== ids.length) {
    throw new VendaInvalidaError('Produto indisponível no catálogo deste ponto de venda');
  }

  if (opts?.sessaoCaixaId) {
    const usaCardapio = await operacaoUsaCardapio(cervejariaId);
    if (usaCardapio) {
      const sessao = await tx.sessaoCaixaOperacao.findUnique({
        where: { id: opts.sessaoCaixaId },
        select: { cardapioId: true, pontoVendaId: true },
      });
      if (!sessao?.pontoVendaId || produtos.some((p) => p.pontoVendaId !== sessao.pontoVendaId)) {
        throw new VendaInvalidaError('Produto indisponível neste PDV');
      }
      const precosTemplate = sessao?.cardapioId
        ? await mapPrecosCardapioOperacao(sessao.cardapioId)
        : null;

      const overridesTurno = await tx.sessaoCaixaProdutoOperacao.findMany({
        where: {
          sessaoCaixaId: opts.sessaoCaixaId,
          produtoId: { in: ids },
          precoUnit: { not: null },
        },
        select: { produtoId: true, volumeMl: true, precoUnit: true },
      });
      const precosTurno = new Map(
        overridesTurno.map((r) => [cardapioProdutoVolumeKey(r.produtoId, r.volumeMl), toNumber(r.precoUnit!)]),
      );

      const produtoPorId = new Map(produtos.map((produto) => [produto.id, produto]));
      for (const linha of itens) {
        const produto = produtoPorId.get(linha.produtoId)!;
        const volumeMenu = isBebidaChopeOperacao(produto) ? linha.volumeMl! : 0;
        const noCardapio = await assertProdutoNoCardapioTurno(opts.sessaoCaixaId, produto.id, volumeMenu);
        if (!noCardapio) {
          throw new VendaInvalidaError('Este item não está no cardápio deste turno');
        }
      }

      await validarChopeDoTurno(tx, opts.sessaoCaixaId, sessao?.pontoVendaId, cervejariaId, produtos, itens, opts.tapsEnabled ?? false);

      return (await Promise.all(itens.map(async (linha): Promise<ItemResolvido | ItemResolvido[]> => {
        const produto = produtoPorId.get(linha.produtoId)!;
        const chope = isBebidaChopeOperacao(produto);
        const volumeMenu = chope ? linha.volumeMl! : 0;
        const precoKey = cardapioProdutoVolumeKey(produto.id, volumeMenu);
        const precoTurno = precosTurno.get(precoKey);
        const precoTemplate = precosTemplate?.get(precoKey);
        const precoCatalogo = chope
          ? toNumber(produto.precos.find((preco) => preco.volumeMl === linha.volumeMl)?.preco ?? 0)
          : toNumber(produto.precos[0]?.preco ?? 0);
        const precoBase = precoTurno ?? precoTemplate ?? precoCatalogo;
        if (produto.combo) return itensDoCombo(tx, produto, linha, precoBase, precoCatalogo, opts.sessaoCaixaId);
        const opcionais = await resolverOpcionais(tx, produto.id, linha.opcionais);
        return {
          produtoId: produto.id,
          tapId: chope ? linha.tapId! : null,
          volumeMl: chope ? linha.volumeMl! : 0,
          nome: produto.nome,
          precoUnit: precoBase + opcionais.reduce((sum, opcional) => sum + opcional.precoAdicional * opcional.quantidade, 0),
          quantidade: linha.quantidade,
          exigePreparo: chope ? false : produto.exigePreparo,
          estacaoPreparo: produto.estacaoPreparo,
          prepararEmPedidoSeparado: !chope && produto.exigePreparo && Boolean((produto as typeof produto & { prepararEmPedidoSeparado?: boolean }).prepararEmPedidoSeparado),
          controlaEstoque: produto.controlaEstoque,
          paraViagem: linha.paraViagem ?? false,
          observacao: linha.observacao?.trim() || null,
          opcionais,
        };
      }))).flat();
    }
  }

  if (opts?.sessaoCaixaId) {
    const sessao = await tx.sessaoCaixaOperacao.findUnique({
      where: { id: opts.sessaoCaixaId },
      select: { pontoVendaId: true },
    });
    if (!sessao?.pontoVendaId || produtos.some((p) => p.pontoVendaId !== sessao.pontoVendaId)) {
      throw new VendaInvalidaError('Produto indisponível neste PDV');
    }
    await validarChopeDoTurno(tx, opts.sessaoCaixaId, sessao?.pontoVendaId, cervejariaId, produtos, itens, opts.tapsEnabled ?? false);
  }

  const produtoPorId = new Map(produtos.map((produto) => [produto.id, produto]));
  return (await Promise.all(itens.map(async (linha): Promise<ItemResolvido | ItemResolvido[]> => {
    const produto = produtoPorId.get(linha.produtoId)!;
    const chope = isBebidaChopeOperacao(produto);
    const precoBase = chope
      ? toNumber(produto.precos.find((preco) => preco.volumeMl === linha.volumeMl)?.preco ?? 0)
      : toNumber(produto.precos[0]?.preco ?? 0);
    if (produto.combo) return itensDoCombo(tx, produto, linha, precoBase, precoBase);
    const opcionais = await resolverOpcionais(tx, produto.id, linha.opcionais);
    return {
      produtoId: produto.id,
      tapId: chope ? linha.tapId! : null,
      volumeMl: chope ? linha.volumeMl! : 0,
      nome: produto.nome,
      precoUnit: precoBase + opcionais.reduce((sum, opcional) => sum + opcional.precoAdicional * opcional.quantidade, 0),
      quantidade: linha.quantidade,
      exigePreparo: chope ? false : produto.exigePreparo,
          estacaoPreparo: produto.estacaoPreparo,
      prepararEmPedidoSeparado: !chope && produto.exigePreparo && Boolean((produto as typeof produto & { prepararEmPedidoSeparado?: boolean }).prepararEmPedidoSeparado),
      controlaEstoque: produto.controlaEstoque,
      paraViagem: linha.paraViagem ?? false,
      observacao: linha.observacao?.trim() || null,
      opcionais,
    };
  }))).flat();
}

/**
 * Chave de 64 bits estavel para o advisory lock. Derivada do par empresa+dia,
 * que e exatamente o escopo em que a senha precisa ser unica.
 */
function lockKeyDaSenha(cervejariaId: string, dia: Date): bigint {
  const digest = createHash('sha256')
    .update(`pedido-operacao:${cervejariaId}:${dia.toISOString().slice(0, 10)}`)
    .digest();
  return BigInt.asIntN(64, digest.readBigUInt64BE(0));
}

export async function proximoNumeroPedidoOperacao(tx: TxClient, cervejariaId: string, dia: Date) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(${lockKeyDaSenha(cervejariaId, dia)})`;
  const ultimo = await tx.pedidoOperacao.findFirst({
    where: { cervejariaId, diaOperacional: dia },
    orderBy: { numero: 'desc' },
    select: { numero: true },
  });
  return (ultimo?.numero ?? 0) + 1;
}

/**
 * Cria o pedido com a senha do dia. A senha e sequencial por empresa e reinicia
 * a cada dia de operacao. Um advisory lock de transacao serializa a alocacao do
 * numero: sem ele, duas vendas simultaneas leem o mesmo maximo e a segunda viola
 * a unique — e no Postgres esse erro aborta a transacao inteira, entao nao ha
 * como tentar de novo por dentro dela.
 */
export async function criarPedidos(
  tx: TxClient,
  params: {
    cervejariaId: string;
    comandaId: string;
    pontoVendaId: string;
    dia: Date;
    criadoPorId: string;
    paraViagem?: boolean;
    observacao?: string;
    itens: ItemResolvido[];
    temCozinha: boolean;
    /** Ausente = Bar desligado (chamadas anteriores ao TAP-181). */
    temBar?: boolean;
    /**
     * Item sem preparo lançado pelo atendente é servido na hora, no balcão:
     * já nasce entregue. O portal deixa falso, porque lá a equipe ainda precisa
     * confirmar Servir.
     */
    balcaoEntregueNoLancamento?: boolean;
  },
) {
  const estacoes = { temCozinha: params.temCozinha, temBar: params.temBar === true };
  const grupos = particionarItensParaPedidos(params.itens, estacoes);
  const pedidos: Array<{ pedido: Awaited<ReturnType<typeof criarPedidoUnico>>; itens: ItemResolvido[] }> = [];
  for (const itens of grupos) {
    pedidos.push({ pedido: await criarPedidoUnico(tx, { ...params, estacoes, itens }), itens });
  }
  return pedidos;
}

/**
 * Balcão (sem preparo) nunca compartilha pedido com uma estação — senão o
 * status da fila mascara itens já servidos — e Cozinha e Bar nunca dividem o
 * mesmo pedido, pois cada fila controla o próprio status. Dentro de cada
 * estação, linhas independentes continuam em pedidos próprios.
 */
export function particionarItensParaPedidos(
  itens: ItemResolvido[],
  estacoesAtivas: boolean | EstacoesAtivas,
): ItemResolvido[][] {
  const estacoes = normalizarEstacoes(estacoesAtivas);
  if (itens.length === 0) return [];
  if ((!estacoes.temCozinha && !estacoes.temBar) || itens.length <= 1) return [itens];

  const balcao = itens.filter((item) => !itemVaiParaPreparo(item, estacoes));
  const grupos: ItemResolvido[][] = [];
  if (balcao.length > 0) grupos.push(balcao);

  for (const estacao of ['COZINHA', 'BAR'] as const) {
    const daEstacao = itens.filter((item) => itemVaiParaPreparo(item, estacoes) && estacaoDoItem(item) === estacao);
    if (daEstacao.length === 0) continue;
    const independentes = daEstacao.filter((item) => item.prepararEmPedidoSeparado);
    const independentesSet = new Set(independentes);
    const comuns = daEstacao.filter((item) => !independentesSet.has(item));
    if (comuns.length > 0) grupos.push(comuns);
    for (const item of independentes) grupos.push([item]);
  }
  return grupos;
}

async function criarPedidoUnico(
  tx: TxClient,
  params: {
    cervejariaId: string;
    comandaId: string;
    pontoVendaId: string;
    dia: Date;
    criadoPorId: string;
    paraViagem?: boolean;
    observacao?: string;
    itens: ItemResolvido[];
    estacoes: EstacoesAtivas;
    balcaoEntregueNoLancamento?: boolean;
  },
) {
  const numero = await proximoNumeroPedidoOperacao(tx, params.cervejariaId, params.dia);

  const pedido = await tx.pedidoOperacao.create({
    data: {
      cervejariaId: params.cervejariaId,
      comandaId: params.comandaId,
      pontoVendaId: params.pontoVendaId,
      numero,
      diaOperacional: params.dia,
      criadoPorId: params.criadoPorId,
      paraViagem: Boolean(params.paraViagem || params.itens.some((item) => item.paraViagem)),
      observacao: params.observacao,
    },
  });

  const itensCriados = [] as Array<{ id: string }>;
  for (const item of params.itens) {
      const vaiParaPreparo = itemVaiParaPreparo(item, params.estacoes);
      const criado = await tx.itemComanda.create({ data: {
      comandaId: params.comandaId,
      produtoId: item.produtoId,
      tapId: item.tapId,
      volumeMl: item.volumeMl,
      quantidade: item.quantidade,
      precoUnit: item.precoUnit,
      nome: item.nome,
      observacao: item.observacao,
      paraViagem: item.paraViagem,
      exigePreparo: vaiParaPreparo,
      estacaoPreparo: estacaoDoItem(item),
      pedidoCozinhaId: pedido.id,
      ...(params.balcaoEntregueNoLancamento && !vaiParaPreparo ? { balcaoAtendidoEm: pedido.createdAt } : {}),
      ...(item.combo ? {
        comboInstanciaId: item.combo.instanciaId,
        comboProdutoId: item.combo.produtoId,
        comboNome: item.combo.nome,
        comboGrupoNome: item.combo.grupoNome,
      } : {}),
    } });
    itensCriados.push(criado);
  }
  for (const [indice, item] of params.itens.entries()) {
    if (item.opcionais.length === 0) continue;
    const itemCriado = itensCriados[indice];
    if (!itemCriado) continue;
    await tx.itemComandaOpcional.createMany({
      data: item.opcionais.map((opcional) => ({
        itemComandaId: itemCriado.id,
        opcionalId: null,
        opcionalCatalogoId: opcional.opcionalCatalogoId ?? opcional.opcionalId,
        nome: opcional.nome,
        precoAdicional: opcional.precoAdicional,
        quantidade: opcional.quantidade,
      })),
    });
  }

  const pedidoComItens = await tx.pedidoOperacao.findUniqueOrThrow({
    where: { id: pedido.id },
    include: { itensComanda: true },
  });

  await registrarHistoricoStatusPedido(tx, pedido.id, 'RECEBIDO', pedido.createdAt);

  return pedidoComItens;
}

type ComandaCompleta = Prisma.ComandaGetPayload<{
  include: {
    pontoVenda: {
      select: {
        cervejaria: {
          select: {
            configuracaoOperacional: { select: { kitchenItemsChargeAtLaunch: true; barItemsChargeAtLaunch: true } };
          };
        };
      };
    };
    evento: {
      select: {
        cervejaria: {
          select: {
            configuracaoOperacional: { select: { kitchenItemsChargeAtLaunch: true; barItemsChargeAtLaunch: true } };
          };
        };
      };
    };
    pedidosOperacao: { include: { itensComanda: { include: { opcionais: true; cancelamentosEntregue: true; pagamentosParciais: { select: { quantidade: true } } } } } };
    itens: true;
    pagamentos: true;
    contaReceber: { include: { pagamentos: true } };
    cliente: { select: { id: true; nome: true; telefone: true } };
  };
}>;

type LinhaFinanceiraComanda = {
  id?: string;
  precoUnit: unknown;
  quantidade: number;
  exigePreparo?: boolean;
  estacaoPreparo?: EstacaoPreparo | null;
  cancelamentoPendenteEm?: unknown;
  canceladoEm?: unknown;
  pedidoCozinhaId?: string | null;
};

type ParametrosFinanceiroComanda<L extends LinhaFinanceiraComanda = LinhaFinanceiraComanda> = {
  status: string;
  totalPersistido?: unknown;
  desconto?: unknown;
  cobrancaAoLancar?: CobrancaAoLancar;
  itensSemPedido: L[];
  pedidos: Array<{ status: string; itens: L[] }>;
};

/** Regra canônica dos valores da comanda operacional, sempre em centavos. */
export function calcularFinanceiroComanda(params: ParametrosFinanceiroComanda) {
  const itensConsumidos = itensNaContaDaComanda(params);
  const ativos = (item: LinhaFinanceiraComanda) => !item.cancelamentoPendenteEm && !item.canceladoEm;
  const cobradoAoLancar = (item: LinhaFinanceiraComanda) =>
    itemCobradoAoLancar({ exigePreparo: item.exigePreparo === true, estacaoPreparo: item.estacaoPreparo }, params.cobrancaAoLancar);
  const subtotal = totalEmCentavos(itensConsumidos);
  const valorEmAberto = params.status === 'ABERTA'
    ? params.pedidos
      .filter((pedido) =>
        !['ENTREGUE', 'CANCELADO', 'CANCELAMENTO_PENDENTE'].includes(pedido.status) &&
        pedido.itens.some((item) => item.exigePreparo),
      )
      .reduce((soma, pedido) => soma + totalEmCentavos(pedido.itens.filter((item) => item.exigePreparo && ativos(item) && !cobradoAoLancar(item))), 0)
    : 0;
  const desconto = centavos(params.desconto ?? 0);
  const total = params.status === 'ABERTA'
    ? Math.max(0, subtotal - desconto)
    : centavos(params.totalPersistido ?? 0);

  return { subtotal, valorEmAberto, desconto, total };
}

/**
 * Itens que já entram na conta (o subtotal): ativos e, quando passam pela
 * cozinha/bar, entregues ou cobrados ao lançar. Só estes podem ser pagos com a
 * comanda aberta (TAP-232).
 */
export function itensNaContaDaComanda<L extends LinhaFinanceiraComanda>(params: ParametrosFinanceiroComanda<L>): L[] {
  const ativos = (item: LinhaFinanceiraComanda) => !item.cancelamentoPendenteEm && !item.canceladoEm;
  const cobradoAoLancar = (item: LinhaFinanceiraComanda) =>
    itemCobradoAoLancar({ exigePreparo: item.exigePreparo === true, estacaoPreparo: item.estacaoPreparo }, params.cobrancaAoLancar);
  const itensConsumidos: L[] = [
    ...params.itensSemPedido.filter((item) => !item.pedidoCozinhaId && ativos(item)),
    ...params.pedidos
      .filter((pedido) => {
        if (pedido.status === 'CANCELAMENTO_PENDENTE') return false;
        if (pedido.status !== 'CANCELADO') return true;
        if (pedido.itens.some((item) => item.exigePreparo && item.cancelamentoPendenteEm && !item.canceladoEm)) return false;
        // canceladoEm prevalece sobre uma marca de solicitação antiga que possa
        // ter ficado gravada junto; itens ativos do mesmo ticket continuam devidos.
        const cancelouPreparoIndividualmente = pedido.itens.some((item) =>
          item.exigePreparo && item.canceladoEm,
        );
        const aindaHaItemAtivo = pedido.itens.some(ativos);
        return cancelouPreparoIndividualmente && aindaHaItemAtivo;
      })
      .flatMap((pedido) => pedido.itens.filter((item) =>
        ativos(item) && (cobradoAoLancar(item) || pedido.status === 'ENTREGUE'),
      )),
  ];
  return itensConsumidos;
}

export function subtotalComandaEmCentavos(
  comanda: Pick<ComandaCompleta, 'status' | 'total' | 'desconto' | 'itens' | 'pedidosOperacao'>,
  cobrancaAoLancar: CobrancaAoLancar = false,
): number {
  return calcularFinanceiroComanda({
    status: comanda.status,
    desconto: comanda.desconto,
    totalPersistido: comanda.total,
    cobrancaAoLancar,
    itensSemPedido: comanda.itens.filter((item) => !item.pedidoCozinhaId),
    pedidos: comanda.pedidosOperacao.map((pedido) => ({ status: pedido.status, itens: pedido.itensComanda })),
  }).subtotal;
}

/**
 * Monta a conta como o operador ve. Total vem persistido na comanda (padrão cervejaria).
 */
/** Pedido feito pelo cliente no portal: o autor gravado é `PORTAL:<clienteId>`. */
export function origemPedido(criadoPorId: string | null | undefined): 'PORTAL' | 'EQUIPE' {
  return criadoPorId?.startsWith('PORTAL:') ? 'PORTAL' : 'EQUIPE';
}

/** Quantas unidades do item já foram pagas com a comanda aberta (TAP-232). */
export function quantidadePagaDoItem(item: { pagamentosParciais?: Array<{ quantidade: number }> | null }): number {
  return (item.pagamentosParciais ?? []).reduce((soma, parcial) => soma + parcial.quantidade, 0);
}

/** O que falta pagar: total da comanda menos o que já foi pago com ela aberta. Nunca negativo. */
export function saldoDaComandaEmCentavos(totalCentavos: number, pagoCentavos: number): number {
  return Math.max(0, totalCentavos - pagoCentavos);
}

export function resumoComanda(comanda: ComandaCompleta, effectiveCobrancaAoLancar: CobrancaAoLancar) {
  if (effectiveCobrancaAoLancar === undefined) {
    throw new CanonicalPdvConfigurationError(
      'CANONICAL_PDV_SETTINGS_CONTEXT_REQUIRED',
      'A configuração canônica validada deve acompanhar o resumo da comanda.',
    );
  }
  const cobrancaAoLancar = effectiveCobrancaAoLancar;
  const pedidos = comanda.pedidosOperacao.map((pedido) => ({
    id: pedido.id,
    numero: pedido.numero,
    status: pedido.status,
    clienteAvisadoEm: pedido.clienteAvisadoEm,
    paraViagem: pedido.paraViagem,
    observacao: pedido.observacao,
    createdAt: pedido.createdAt,
    origem: origemPedido(pedido.criadoPorId),
    itens: pedido.itensComanda.map((item) => ({
      id: item.id,
      produtoId: item.produtoId ?? '',
      tapId: item.tapId ?? null,
      volumeMl: item.volumeMl,
      nome: item.nome ?? '',
      precoUnit: toNumber(item.precoUnit),
      quantidade: item.quantidade,
      paraViagem: item.paraViagem,
      cancelamentoPendenteEm: item.cancelamentoPendenteEm,
      canceladoEm: item.canceladoEm,
      cancelamentosEntregue: item.cancelamentosEntregue?.map((cancelamento) => ({
        id: cancelamento.id,
        quantidade: cancelamento.quantidade,
        valorRetirado: toNumber(cancelamento.valorRetirado),
        motivo: cancelamento.motivo,
        tratamentoEstoque: cancelamento.tratamentoEstoque,
        createdAt: cancelamento.createdAt,
      })),
      observacao: item.observacao,
      opcionais: item.opcionais.map((opcional) => ({
        id: opcional.id,
        nome: opcional.nome,
        precoAdicional: toNumber(opcional.precoAdicional),
        quantidade: opcional.quantidade,
      })),
      subtotal: reais(centavos(item.precoUnit) * item.quantidade),
      quantidadePaga: quantidadePagaDoItem(item),
      exigePreparo: item.exigePreparo,
      estacaoPreparo: estacaoDoItem(item),
      balcaoAtendidoEm: item.balcaoAtendidoEm ?? null,
      combo: item.comboInstanciaId
        ? { instanciaId: item.comboInstanciaId, produtoId: item.comboProdutoId, nome: item.comboNome ?? '', grupoNome: item.comboGrupoNome ?? '' }
        : null,
    })),
  }));

  const financeiro = calcularFinanceiroComanda({
    status: comanda.status,
    totalPersistido: comanda.total,
    desconto: comanda.desconto,
    cobrancaAoLancar,
    itensSemPedido: comanda.itens.filter((item) => !item.pedidoCozinhaId),
    pedidos: comanda.pedidosOperacao.map((pedido) => ({ status: pedido.status, itens: pedido.itensComanda })),
  });
  const pagoCentavos = comanda.pagamentos.reduce((soma, pagamento) => soma + centavos(pagamento.valor), 0);

  return {
    id: comanda.id,
    tipo: comanda.tipo,
    identificador: comanda.identificador,
    numero: comanda.numero,
    cliente: comanda.cliente,
    status: comanda.status,
    pontoVendaId: comanda.pontoVendaId,
    ocorrenciaId: comanda.ocorrenciaId ?? null,
    createdAt: comanda.createdAt,
    fechadaEm: comanda.fechadaEm,
    subtotal: reais(financeiro.subtotal),
    desconto: reais(financeiro.desconto),
    total: reais(financeiro.total),
    valorEmAberto: reais(financeiro.valorEmAberto),
    /** TAP-232: com a comanda aberta, o que já foi pago escolhendo itens; falta é o que o fechamento cobra. */
    pago: reais(pagoCentavos),
    falta: reais(comanda.status === 'ABERTA' ? saldoDaComandaEmCentavos(financeiro.total, pagoCentavos) : 0),
    solicitacaoPagamentoEm: comanda.solicitacaoPagamentoEm ?? null,
    pedidos,
    pagamentos: comanda.pagamentos.map((pagamento) => ({
      id: pagamento.id,
      forma: pagamento.forma,
      valor: toNumber(pagamento.valor),
      valorRecebido: pagamento.valorRecebido === null ? null : toNumber(pagamento.valorRecebido),
      troco: pagamento.troco === null ? null : toNumber(pagamento.troco),
      pagoEm: pagamento.pagoEm,
    })),
    contaPendente: comanda.contaReceber
      ? {
          id: comanda.contaReceber.id,
          valorOriginal: toNumber(comanda.contaReceber.valorOriginal),
          recebido: comanda.contaReceber.pagamentos.reduce((sum, pagamento) => sum + toNumber(pagamento.valor), 0),
          saldo: Math.max(0, toNumber(comanda.contaReceber.valorOriginal) - comanda.contaReceber.pagamentos.reduce((sum, pagamento) => sum + toNumber(pagamento.valor), 0)),
        }
      : null,
  };
}

export interface PagamentoInput {
  forma: 'DINHEIRO' | 'PIX' | 'CARTAO_DEBITO' | 'CARTAO_CREDITO';
  valor: number;
  /** Quanto o cliente entregou em especie. So faz sentido no dinheiro. */
  valorRecebido?: number;
}

export interface PagamentoResolvido extends PagamentoInput {
  troco: number | null;
}

/**
 * Confere que os pagamentos quitam exatamente o valor devido e calcula o troco
 * do dinheiro. Pagar a mais so e valido em especie, onde a diferenca volta como
 * troco; no Pix ou cartao seria dinheiro cobrado a maior.
 */
export function resolverPagamentos(
  pagamentos: PagamentoInput[],
  devidoEmCentavos: number,
): PagamentoResolvido[] {
  if (pagamentos.length === 0) {
    if (devidoEmCentavos === 0) return [];
    throw new VendaInvalidaError('Informe como o cliente pagou');
  }

  const somaEmCentavos = pagamentos.reduce((soma, pagamento) => soma + centavos(pagamento.valor), 0);

  if (somaEmCentavos !== devidoEmCentavos) {
    throw new VendaInvalidaError(
      `Os pagamentos somam ${reais(somaEmCentavos).toFixed(2)} e a conta é ${reais(devidoEmCentavos).toFixed(2)}`,
    );
  }

  return pagamentos.map((pagamento) => {
    if (pagamento.valorRecebido === undefined) return { ...pagamento, troco: null };

    if (pagamento.forma !== 'DINHEIRO') {
      throw new VendaInvalidaError('Troco só existe em pagamento com dinheiro');
    }

    const trocoEmCentavos = centavos(pagamento.valorRecebido) - centavos(pagamento.valor);
    if (trocoEmCentavos < 0) {
      throw new VendaInvalidaError('O valor recebido é menor que o valor a pagar');
    }

    return { ...pagamento, troco: reais(trocoEmCentavos) };
  });
}
