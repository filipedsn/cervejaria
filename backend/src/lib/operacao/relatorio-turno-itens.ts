import { toNumber } from '../utils.js';
import { itemContaNaVendaLiquida } from '../venda-liquida.js';
import { agregarOpcionaisVendidos, type ItemComOpcionaisDashboard } from './dashboard-opcionais.js';

export type ItemRelatorioTurno = ItemComOpcionaisDashboard & {
  produtoId: string | null;
  nome?: string | null;
  volumeMl?: number | null;
  precoUnit: unknown;
  tapId?: string | null;
  produto?: { categoria?: string | null } | null;
};

/**
 * Agrega linhas de produto do relatório de turno (somente o host).
 * Opcionais ficam em {@link agregarRelatorioTurnoItens}.porOpcional.
 */
export function agregarProdutosRelatorioTurno(itens: ItemRelatorioTurno[]) {
  const porProduto = new Map<
    string,
    { produtoId: string; nome: string; categoria: string; volumeMl: number; quantidade: number; receita: number }
  >();
  let itensVendidos = 0;

  for (const item of itens) {
    if (!item.produtoId || !itemContaNaVendaLiquida(item)) continue;
    itensVendidos += item.quantidade;
    const itemValor = toNumber(item.precoUnit) * item.quantidade;
    const volumeMl = item.volumeMl ?? 0;
    const chaveProduto = `${item.produtoId}:${volumeMl}`;
    const categoria = item.tapId ? 'Chope' : item.produto?.categoria?.trim() || 'Outros';
    const nome = item.nome ?? 'Item';
    const nomeComVolume = volumeMl > 0 && !new RegExp(`\\b${volumeMl}\\s*ml\\b`, 'i').test(nome)
      ? `${nome} (${volumeMl} ml)`
      : nome;
    const prod = porProduto.get(chaveProduto) ?? {
      produtoId: item.produtoId,
      nome: nomeComVolume,
      categoria,
      volumeMl,
      quantidade: 0,
      receita: 0,
    };
    prod.quantidade += item.quantidade;
    prod.receita += itemValor;
    porProduto.set(chaveProduto, prod);
  }

  return { porProduto, itensVendidos };
}

/** Produtos host + opcionais (qty/receita do adicional) para o resumo do turno. */
export function agregarRelatorioTurnoItens(itens: ItemRelatorioTurno[], vendasTotal: number) {
  const { porProduto, itensVendidos } = agregarProdutosRelatorioTurno(itens);
  const receitaTotal = vendasTotal;
  const porProdutoArr = Array.from(porProduto.values())
    .map((produto) => ({
      ...produto,
      receita: Math.round(produto.receita * 100) / 100,
      percentual: receitaTotal > 0 ? Math.round((produto.receita / receitaTotal) * 100) : 0,
    }))
    .sort((a, b) => b.receita - a.receita);

  const opcionaisAgg = agregarOpcionaisVendidos(itens, receitaTotal);
  return {
    itensVendidos,
    porProduto: porProdutoArr,
    porOpcional: opcionaisAgg.porOpcional,
    receitaOpcionais: opcionaisAgg.receitaOpcionais,
    unidadesOpcionais: opcionaisAgg.unidadesOpcionais,
    percentualReceitaOpcionais: opcionaisAgg.percentualReceitaOpcionais,
  };
}
