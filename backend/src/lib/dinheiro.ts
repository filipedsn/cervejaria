import { toNumber } from './utils.js';

/**
 * Dinheiro em centavos (TAP-230): a conta é feita em inteiros e só vira reais
 * na borda (resposta, frase). Soma de float erra centavo em venda com muitos
 * itens (0,1 + 0,2 ≠ 0,3).
 */

/** Reais (número, string ou Decimal do Prisma) → centavos inteiros. */
export function centavos(valor: unknown): number {
  return Math.round(toNumber(valor) * 100);
}

/** Centavos inteiros → reais. */
export function reais(valorEmCentavos: number): number {
  return valorEmCentavos / 100;
}

/** Soma de valores já em centavos. */
export function somarCentavos(valores: Iterable<number>): number {
  let soma = 0;
  for (const valor of valores) soma += valor;
  return soma;
}

/** Soma de valores em reais, feita em centavos. */
export function somarReaisEmCentavos(valores: Iterable<unknown>): number {
  let soma = 0;
  for (const valor of valores) soma += centavos(valor);
  return soma;
}

/** Preço unitário × quantidade de cada linha, somado em centavos. */
export function totalEmCentavos(itens: Array<{ precoUnit: unknown; quantidade: number }>): number {
  return itens.reduce(
    (soma, item) => soma + centavos(item.precoUnit) * item.quantidade,
    0,
  );
}

/** Arredonda reais para o centavo (o antigo `Math.round(x * 100) / 100`). */
export function arredondarReais(valor: unknown): number {
  return reais(centavos(valor));
}
