/** Funções que rodam dentro da página. Precisam ser completas: o navegador não enxerga o resto do arquivo. */
export interface TextoFraco { texto: string; contraste: number; cor: string; fundo: string; classe: string }

/** Textos visíveis abaixo do mínimo da WCAG AA: 4,5, ou 3 para texto grande. Botão desligado não conta. */
export function textosFracos(): TextoFraco[] {
  const tela = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
  tela.canvas.width = 1; tela.canvas.height = 1;
  const guardadas = new Map<string, number[]>();
  const rgba = (cor: string) => {
    let valor = guardadas.get(cor);
    if (!valor) {
      tela.clearRect(0, 0, 1, 1); tela.fillStyle = '#000'; tela.fillStyle = cor; tela.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = tela.getImageData(0, 0, 1, 1).data;
      valor = [r, g, b, a / 255]; guardadas.set(cor, valor);
    }
    return valor;
  };
  const sobre = (cima: number[], baixo: number[]) => [0, 1, 2].map((i) => cima[i] * cima[3] + baixo[i] * (1 - cima[3])).concat(1);
  const luz = (cor: number[]) => { const [r, g, b] = cor.map((v) => v / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const razao = (a: number[], b: number[]) => { const [x, y] = [luz(a), luz(b)]; return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const hex = (cor: number[]) => `#${cor.slice(0, 3).map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
  const base = rgba(getComputedStyle(document.documentElement).colorScheme.includes('dark') ? '#000' : '#fff');

  /** Fundos possíveis atrás do elemento; um degradê vale por cada cor dele. */
  const fundos = (elemento: Element): number[][] => {
    const camadas: number[][][] = [];
    for (let atual: Element | null = elemento; atual; atual = atual.parentElement) {
      const estilo = getComputedStyle(atual);
      const degrade = estilo.backgroundImage.includes('gradient') ? [...estilo.backgroundImage.matchAll(/(?:rgba?|oklab|oklch|color)\([^()]*\)/g)].map((achado) => rgba(achado[0])) : [];
      if (degrade.length) camadas.push(degrade);
      const solida = rgba(estilo.backgroundColor);
      if (solida[3] > 0) camadas.push([solida]);
      if (solida[3] >= 0.999 || (degrade.length > 0 && degrade.every((cor) => cor[3] >= 0.999))) break;
    }
    return camadas.reverse().reduce<number[][]>((prontos, camada) => prontos.flatMap((fundo) => camada.map((cor) => sobre(cor, fundo))).slice(0, 16), [base]);
  };
  const visto = new Map<string, TextoFraco>();
  const andador = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (andador.nextNode()) {
    const texto = andador.currentNode.textContent?.trim();
    const elemento = andador.currentNode.parentElement;
    if (!texto || !elemento || /^\p{Extended_Pictographic}+$/u.test(texto) || ['SCRIPT', 'STYLE', 'OPTION'].includes(elemento.tagName)) continue;
    const caixa = elemento.getBoundingClientRect();
    if (caixa.width < 2 || caixa.height < 2 || !elemento.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    if (elemento.closest('[disabled],[aria-disabled="true"],fieldset:disabled')) continue;
    let opacidade = 1;
    for (let atual: Element | null = elemento; atual; atual = atual.parentElement) opacidade *= Number(getComputedStyle(atual).opacity);
    const estilo = getComputedStyle(elemento);
    const tamanho = parseFloat(estilo.fontSize);
    if (tamanho === 0) continue;
    const grande = tamanho >= 24 || (tamanho >= 18.66 && Number(estilo.fontWeight) >= 700);
    const cor = [...rgba(estilo.color)]; cor[3] *= opacidade;
    let pior = { contraste: 99, fundo: '' };
    for (const fundo of fundos(elemento)) { const valor = razao(sobre(cor, fundo), fundo); if (valor < pior.contraste) pior = { contraste: valor, fundo: hex(fundo) }; }
    if (pior.contraste >= (grande ? 3 : 4.5)) continue;
    const classe = String(elemento.getAttribute('class') ?? elemento.parentElement?.getAttribute('class') ?? '').slice(0, 140);
    visto.set(`${classe}|${pior.fundo}|${hex(cor)}`, { texto: texto.slice(0, 50), contraste: Number(pior.contraste.toFixed(2)), cor: hex(cor), fundo: pior.fundo, classe });
  }
  return [...visto.values()];
}

/** Retrato das cores calculadas de cada elemento, sem textos nem horários, para comparar antes e depois. */
export function cores(): string[] {
  const lista = new Set<string>();
  for (const elemento of document.querySelectorAll('body, body *')) {
    if (!elemento.checkVisibility() || elemento.closest('svg') !== (elemento.tagName === 'svg' ? elemento : null)) continue;
    const e = getComputedStyle(elemento);
    lista.add([elemento.tagName, String(elemento.getAttribute('class') ?? '').slice(0, 160), e.color, e.backgroundColor, e.borderTopWidth === '0px' ? '-' : e.borderTopColor, e.boxShadow, e.backgroundImage.slice(0, 200)].join(' | '));
  }
  return [...lista].sort();
}
