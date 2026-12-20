/** Pergunta ou aviso do próprio app, no lugar das caixas do navegador (`confirm` e `alert`). */
export type Pergunta = {
  titulo: string;
  mensagem?: string;
  /** Texto do botão que confirma. */
  acao: string;
  /** Texto do botão que desiste; sem ele, é só um aviso. */
  voltar?: string;
  tipo: 'perigo' | 'atencao' | 'info';
};

type Aberta = { pergunta: Pergunta; responder: (sim: boolean) => void };

let fila: Aberta[] = [];
const ouvintes = new Set<() => void>();
const avisarOuvintes = () => ouvintes.forEach((ouvinte) => ouvinte());

export function ouvirPergunta(ouvinte: () => void): () => void {
  ouvintes.add(ouvinte);
  return () => ouvintes.delete(ouvinte);
}

export const perguntaAberta = (): Aberta | null => fila[0] ?? null;

/** Abre a janela e responde `true` só quando a pessoa confirma. */
export function confirmar(pergunta: Pergunta): Promise<boolean> {
  return new Promise((resolve) => {
    const aberta: Aberta = {
      pergunta,
      responder: (sim) => {
        if (!fila.includes(aberta)) return;
        fila = fila.filter((item) => item !== aberta);
        avisarOuvintes();
        resolve(sim);
      },
    };
    fila = [...fila, aberta];
    avisarOuvintes();
  });
}

export function avisar(titulo: string, mensagem?: string): Promise<boolean> {
  return confirmar({ titulo, mensagem, acao: 'Entendi', tipo: 'atencao' });
}
