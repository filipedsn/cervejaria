/**
 * TAP-218 — funções puras da conciliação do histórico do modelo por evento.
 *
 * Sem acesso a banco: o script `conciliar-historico-legado.ts` busca os números
 * pelas mesmas funções das telas antigas e da tela canônica e usa estas funções
 * para comparar e escrever o relatório. Só valores agregados (ids, contagens e
 * valores); nenhum nome ou telefone entra aqui.
 */

export const TOLERANCIA_CENTAVOS = 0.005;

const PARAMETROS_PERMITIDOS = new Set(['schema', 'connection_limit', 'pool_timeout', 'sslmode']);

/** Recusa qualquer banco que não seja o Postgres DEV local (porta 5434, banco cervejaria_dev). */
export function validarAmbienteConciliacao(env: NodeJS.ProcessEnv): void {
  if (env.NODE_ENV !== 'development') throw new Error('Conciliação permitida somente em DEV (NODE_ENV=development)');
  let url: URL;
  try {
    url = new URL(env.DATABASE_URL ?? '');
  } catch {
    throw new Error('DATABASE_URL inválida para a conciliação DEV');
  }
  if (!['postgres:', 'postgresql:'].includes(url.protocol)
    || !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
    || url.port !== '5434'
    || url.pathname !== '/cervejaria_dev'
    || url.hash
    || [...url.searchParams.keys()].some((key) => !PARAMETROS_PERMITIDOS.has(key))) {
    throw new Error('Conciliação exige PostgreSQL DEV local na porta 5434 e banco cervejaria_dev');
  }
  if (Object.keys(env).some((key) => /^PROD(?:_|$)/i.test(key))) {
    throw new Error('Variável de produção presente no ambiente; conciliação recusada');
  }
}

export type Totais = {
  /** Total vendido (soma do total das comandas fechadas). */
  vendido: number;
  /** Número de vendas fechadas: comandas + vendas avulsas. */
  comandas: number;
  /** Recebido por forma de pagamento. */
  porForma: Record<string, number>;
};

export type Diferenca = { campo: string; antiga: number; canonica: number; diferenca: number };

export type Comparacao = { igual: boolean; diferencas: Diferenca[] };

export function arredondar(valor: number): number {
  return Math.round(valor * 100) / 100;
}

export function totaisVazios(): Totais {
  return { vendido: 0, comandas: 0, porForma: {} };
}

export function somarTotais(a: Totais, b: Totais): Totais {
  const porForma: Record<string, number> = { ...a.porForma };
  for (const [forma, valor] of Object.entries(b.porForma)) porForma[forma] = arredondar((porForma[forma] ?? 0) + valor);
  return { vendido: arredondar(a.vendido + b.vendido), comandas: a.comandas + b.comandas, porForma };
}

export function porFormaDeLista(lista: Array<{ forma: string; valor: number }>): Record<string, number> {
  const porForma: Record<string, number> = {};
  for (const { forma, valor } of lista) porForma[forma] = arredondar((porForma[forma] ?? 0) + valor);
  return porForma;
}

/**
 * Compara os números de uma tela antiga com os da tela canônica.
 * Uma forma de pagamento ausente de um lado vale zero.
 */
export function compararTotais(antiga: Totais, canonica: Totais, tolerancia = TOLERANCIA_CENTAVOS): Comparacao {
  const diferencas: Diferenca[] = [];
  const registrar = (campo: string, a: number, c: number) => {
    const diferenca = arredondar(c - a);
    if (Math.abs(c - a) > tolerancia) diferencas.push({ campo, antiga: arredondar(a), canonica: arredondar(c), diferenca });
  };
  registrar('vendido', antiga.vendido, canonica.vendido);
  registrar('comandas', antiga.comandas, canonica.comandas);
  const formas = [...new Set([...Object.keys(antiga.porForma), ...Object.keys(canonica.porForma)])].sort();
  for (const forma of formas) registrar(`recebido.${forma}`, antiga.porForma[forma] ?? 0, canonica.porForma[forma] ?? 0);
  return { igual: diferencas.length === 0, diferencas };
}

export type Mes = { ano: number; mes: number };

/** Meses de `inicio` até `fim`, inclusive. */
export function mesesEntre(inicio: Mes, fim: Mes): Mes[] {
  const meses: Mes[] = [];
  let { ano, mes } = inicio;
  while (ano < fim.ano || (ano === fim.ano && mes <= fim.mes)) {
    meses.push({ ano, mes });
    mes += 1;
    if (mes > 12) { mes = 1; ano += 1; }
  }
  return meses;
}

export function chaveMes({ ano, mes }: Mes): string {
  return `${ano}-${String(mes).padStart(2, '0')}`;
}

export type RankingTotais = { participantes: number; totalMl: number; porCliente: Map<string, number> };

/** Soma o ranking de chope (por id de cliente) sem guardar nome nem telefone. */
export function rankingTotais(linhas: Array<{ clienteId: string; totalMl: number }>): RankingTotais {
  const porCliente = new Map<string, number>();
  for (const linha of linhas) porCliente.set(linha.clienteId, (porCliente.get(linha.clienteId) ?? 0) + linha.totalMl);
  return { participantes: porCliente.size, totalMl: [...porCliente.values()].reduce((s, v) => s + v, 0), porCliente };
}

export type ComparacaoRanking = {
  igual: boolean;
  participantes: { antiga: number; canonica: number };
  totalMl: { antiga: number; canonica: number };
  /** Clientes com litragem diferente (ou presentes só de um lado). */
  clientesDivergentes: number;
};

export function compararRanking(antiga: RankingTotais, canonica: RankingTotais): ComparacaoRanking {
  const ids = new Set([...antiga.porCliente.keys(), ...canonica.porCliente.keys()]);
  let clientesDivergentes = 0;
  for (const id of ids) if ((antiga.porCliente.get(id) ?? 0) !== (canonica.porCliente.get(id) ?? 0)) clientesDivergentes += 1;
  return {
    igual: clientesDivergentes === 0,
    participantes: { antiga: antiga.participantes, canonica: canonica.participantes },
    totalMl: { antiga: antiga.totalMl, canonica: canonica.totalMl },
    clientesDivergentes,
  };
}

export type ComandaNaoMapeada = {
  comandaId: string;
  cervejariaId: string;
  empresaAtiva: boolean;
  temPontoVenda: boolean;
  valor: number;
  mesFechamento: string | null;
};

/** Explica por que uma comanda do modelo por evento ficou fora do modelo PDV. */
export function explicarNaoMapeada(comanda: ComandaNaoMapeada): string {
  const motivos: string[] = [];
  if (!comanda.empresaAtiva) motivos.push('empresa inativa');
  if (!comanda.temPontoVenda) motivos.push('empresa sem ponto de venda, fora da migração PDV');
  if (motivos.length === 0) motivos.push('empresa ativa com ponto de venda: precisa de análise');
  return motivos.join('; ');
}

export function brl(valor: number): string {
  return `R$ ${arredondar(valor).toFixed(2).replace('.', ',')}`;
}

export function descreverDiferencas(diferencas: Diferenca[]): string {
  return diferencas
    .map((d) => `${d.campo}: antiga ${d.campo === 'comandas' ? d.antiga : brl(d.antiga)} · canônica ${d.campo === 'comandas' ? d.canonica : brl(d.canonica)}`)
    .join('; ');
}
