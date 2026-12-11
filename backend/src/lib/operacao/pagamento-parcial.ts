import { DomainError } from '../domain-error.js';
import { centavos, reais } from '../dinheiro.js';
import { VendaInvalidaError } from './venda.js';

/**
 * TAP-232 — pagamento parcial por itens com a comanda aberta.
 *
 * Quem sai antes paga só o que consumiu: o atendente escolhe os itens (e quantas
 * unidades de cada), recebe e a comanda continua aberta. O total da comanda não
 * muda; o que já foi pago fica nos pagamentos e o fechamento cobra só o que falta.
 * Funções puras: a rota carrega a comanda, chama estas regras e grava.
 */

/** Item da comanda visto pela regra: quanto custa, quanto existe e quanto já foi pago. */
export interface ItemPagavel {
  id: string;
  nome: string;
  precoUnit: unknown;
  quantidade: number;
  quantidadePaga: number;
  /** Entra na conta agora (ativo e entregue ou cobrado ao lançar). */
  naConta: boolean;
}

export interface LinhaPagamentoParcial {
  itemId: string;
  nome: string;
  quantidade: number;
  valorCentavos: number;
}

/**
 * Confere a escolha do atendente contra a comanda como está agora e devolve o
 * valor de cada linha. Recusa item repetido, que saiu da conta ou quantidade
 * maior que a que ainda falta pagar.
 */
export function montarPagamentoParcial(
  selecao: Array<{ itemId: string; quantidade: number }>,
  itens: ItemPagavel[],
): { linhas: LinhaPagamentoParcial[]; totalCentavos: number } {
  if (selecao.length === 0) throw new VendaInvalidaError('Escolha ao menos um item para pagar');
  const vistos = new Set<string>();
  const porId = new Map(itens.map((item) => [item.id, item]));
  const linhas = selecao.map((escolha) => {
    if (vistos.has(escolha.itemId)) throw new VendaInvalidaError('Um item foi escolhido duas vezes');
    vistos.add(escolha.itemId);
    if (!Number.isInteger(escolha.quantidade) || escolha.quantidade < 1) {
      throw new VendaInvalidaError('Quantidade inválida para pagar');
    }
    const item = porId.get(escolha.itemId);
    if (!item) {
      throw new DomainError('PAGAMENTO_PARCIAL_ITEM_AUSENTE', 409, 'Um dos itens não está mais na comanda. Atualize a comanda.');
    }
    if (!item.naConta) {
      throw new DomainError('PAGAMENTO_PARCIAL_ITEM_FORA_DA_CONTA', 409, `${item.nome} ainda não entrou na conta (cancelado ou não entregue)`);
    }
    const disponivel = item.quantidade - item.quantidadePaga;
    if (disponivel <= 0) {
      throw new DomainError('PAGAMENTO_PARCIAL_ITEM_JA_PAGO', 409, `${item.nome} já foi pago`);
    }
    if (escolha.quantidade > disponivel) {
      throw new DomainError('PAGAMENTO_PARCIAL_QUANTIDADE', 409, `Só falta pagar ${disponivel} de ${item.nome}`);
    }
    return {
      itemId: item.id,
      nome: item.nome,
      quantidade: escolha.quantidade,
      valorCentavos: centavos(item.precoUnit) * escolha.quantidade,
    };
  });
  const totalCentavos = linhas.reduce((soma, linha) => soma + linha.valorCentavos, 0);
  if (totalCentavos <= 0) throw new VendaInvalidaError('Esses itens não têm valor a pagar');
  return { linhas, totalCentavos };
}

/**
 * O pagamento parcial não pode passar do que falta na comanda (o desconto da
 * comanda vale sobre o que falta). Se passar, o certo é fechar a comanda.
 */
export function assertCabeNoQueFalta(valorCentavos: number, faltaCentavos: number): void {
  if (valorCentavos > faltaCentavos) {
    throw new DomainError(
      'PAGAMENTO_PARCIAL_ACIMA_DO_SALDO',
      409,
      `Esses itens (${formatar(valorCentavos)}) passam do que falta pagar na comanda (${formatar(faltaCentavos)}). Feche a comanda.`,
    );
  }
}

/** Unidades do item que não podem sair da comanda porque já foram pagas. */
export function assertNaoMexeNoQueFoiPago(params: {
  nome: string;
  quantidadeAtual: number;
  quantidadePaga: number;
  quantidadeQueSai: number;
}): void {
  if (params.quantidadePaga <= 0) return;
  const restante = params.quantidadeAtual - params.quantidadeQueSai;
  if (restante < params.quantidadePaga) {
    throw new DomainError(
      'ITEM_JA_PAGO',
      409,
      params.quantidadePaga === params.quantidadeAtual
        ? `${params.nome} já foi pago e não pode ser cancelado nem alterado`
        : `Já foram pagas ${params.quantidadePaga} unidade(s) de ${params.nome}; só o que não foi pago pode sair da comanda`,
    );
  }
}

function formatar(valorCentavos: number): string {
  return `R$ ${reais(valorCentavos).toFixed(2).replace('.', ',')}`;
}
