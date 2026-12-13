/**
 * Formato das respostas do servidor, aprendido a cada execução com chamadas de verdade.
 *
 * As telas simuladas respondem no lugar da API. Se a simulação envelhece (campo que
 * mudou de nome, modo que deixou de existir), o teste passa ou falha pelo motivo errado.
 * Aqui toda resposta simulada é comparada com o que o servidor devolveu de fato.
 */

type Formato = {
  tipos: Set<string>;
  chaves?: Map<string, { formato: Formato; presente: number }>;
  objetos: number;
  item?: Formato;
};

export type Amostra = { metodo: string; caminho: string; status: number; corpo: unknown };

const novoFormato = (): Formato => ({ tipos: new Set(), objetos: 0 });

/** cuid, uuid ou id numérico longo: o segmento é um identificador, não o nome da rota. */
const ehId = (segmento: string) => /^c[a-z0-9]{20,}$/.test(segmento) || /^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(segmento);

export function padraoDaRota(caminho: string) {
  return caminho.split('?')[0]!.split('/').map((segmento) => (ehId(segmento) ? ':id' : segmento)).join('/');
}

function aprender(formato: Formato, valor: unknown) {
  if (valor === null || valor === undefined) { formato.tipos.add('null'); return; }
  if (Array.isArray(valor)) {
    formato.tipos.add('array');
    formato.item ??= novoFormato();
    for (const item of valor) aprender(formato.item, item);
    return;
  }
  if (typeof valor === 'object') {
    formato.tipos.add('object');
    formato.chaves ??= new Map();
    formato.objetos += 1;
    for (const [chave, conteudo] of Object.entries(valor)) {
      const atual = formato.chaves.get(chave) ?? { formato: novoFormato(), presente: 0 };
      atual.presente += 1;
      aprender(atual.formato, conteudo);
      formato.chaves.set(chave, atual);
    }
    return;
  }
  formato.tipos.add(typeof valor);
}

function comparar(formato: Formato, valor: unknown, onde: string, erros: string[]) {
  // Só se viu null: não há o que exigir do conteúdo.
  if (![...formato.tipos].some((tipo) => tipo !== 'null')) return;
  if (valor === null || valor === undefined) {
    if (!formato.tipos.has('null') && valor === undefined) erros.push(`${onde}: ausente`);
    return;
  }
  const tipo = Array.isArray(valor) ? 'array' : typeof valor;
  if (!formato.tipos.has(tipo)) {
    erros.push(`${onde}: o servidor manda ${[...formato.tipos].join(' ou ')}, a simulação manda ${tipo}`);
    return;
  }
  if (tipo === 'array') {
    (valor as unknown[]).forEach((item, indice) => {
      // Lista que veio vazia do servidor não ensina o formato do item.
      if (formato.item?.tipos.size) comparar(formato.item, item, `${onde}[${indice}]`, erros);
    });
    return;
  }
  if (tipo !== 'object') return;
  const objeto = valor as Record<string, unknown>;
  for (const [chave, { formato: esperado, presente }] of formato.chaves ?? []) {
    if (chave in objeto) comparar(esperado, objeto[chave], `${onde}.${chave}`, erros);
    else if (presente === formato.objetos) erros.push(`${onde}.${chave}: falta na simulação`);
  }
  for (const chave of Object.keys(objeto)) {
    if (!formato.chaves?.has(chave)) erros.push(`${onde}.${chave}: o servidor não manda este campo`);
  }
}

export class FormatosReais {
  private readonly rotas = new Map<string, { formato: Formato; corpos: unknown[] }>();

  aprender({ metodo, caminho, status, corpo }: Amostra) {
    if (status < 200 || status > 299) return;
    const chave = `${metodo} ${padraoDaRota(caminho)}`;
    const rota = this.rotas.get(chave) ?? { formato: novoFormato(), corpos: [] };
    aprender(rota.formato, corpo);
    rota.corpos.push(corpo);
    this.rotas.set(chave, rota);
  }

  /** A simulação usa ids próprios ("pedido-1"): casa com a rota real pelo desenho do caminho. */
  private achar(metodo: string, caminho: string) {
    const partes = caminho.split('?')[0]!.split('/');
    let melhor: { formato: Formato; corpos: unknown[] } | undefined;
    let pontos = -1;
    for (const [chave, rota] of this.rotas) {
      const [outroMetodo, padrao] = chave.split(' ') as [string, string];
      const segmentos = padrao.split('/');
      if (outroMetodo !== metodo || segmentos.length !== partes.length) continue;
      if (!segmentos.every((segmento, indice) => segmento === ':id' || segmento === partes[indice])) continue;
      const exatos = segmentos.filter((segmento) => segmento !== ':id').length;
      if (exatos > pontos) { pontos = exatos; melhor = rota; }
    }
    return melhor;
  }

  conhece(metodo: string, caminho: string) {
    return Boolean(this.achar(metodo, caminho));
  }

  /** Cópia da resposta verdadeira (a última gravada, ou a que atender ao critério). */
  corpo<T = any>(metodo: string, caminho: string, criterio: (corpo: any) => boolean = () => true): T {
    const corpo = this.achar(metodo, caminho)?.corpos.filter(criterio).at(-1);
    if (corpo === undefined) throw new Error(`Sem resposta real gravada para ${metodo} ${caminho}. Acrescente a chamada em gravar-respostas.ts.`);
    return structuredClone(corpo) as T;
  }

  diferencas(metodo: string, caminho: string, corpo: unknown): string[] {
    const rota = this.achar(metodo, caminho);
    if (!rota) return [`${metodo} ${caminho}: rota simulada que o servidor real não respondeu`];
    const erros: string[] = [];
    comparar(rota.formato, corpo, `${metodo} ${padraoDaRota(caminho)} →`, erros);
    return erros;
  }
}
