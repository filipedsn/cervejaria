import type { OperacaoDashboard } from './operacao';

type TurnoDoQuadro = OperacaoDashboard['turnosRecentes'][number];

export const MESES = [
  'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
  'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro',
];

const DIAS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'] as const;

export interface MediaDoDia {
  dia: string;
  media: number;
  turnos: number;
}

/**
 * Média de vendas por turno em cada dia da semana, de segunda a domingo. Vale o dia em que o turno
 * abriu: o que fecha depois da meia-noite continua no dia certo. Turno sem venda (só recebeu
 * dívida) fica fora, senão puxaria a média para baixo.
 */
export function mediaPorDiaDaSemana(
  turnos: Array<Pick<TurnoDoQuadro, 'abertoEm' | 'receitaTotal'>>,
): MediaDoDia[] {
  const soma = DIAS.map(() => ({ total: 0, turnos: 0 }));
  for (const turno of turnos) {
    if (turno.receitaTotal === 0) continue;
    const dia = soma[new Date(turno.abertoEm).getDay()];
    dia.total += turno.receitaTotal;
    dia.turnos += 1;
  }
  return [1, 2, 3, 4, 5, 6, 0]
    .filter((i) => soma[i].turnos > 0)
    .map((i) => ({ dia: DIAS[i], media: soma[i].total / soma[i].turnos, turnos: soma[i].turnos }));
}

/** "Sáb, 19 dez": o dia em que o turno abriu. */
export function diaDoTurno(abertoEm: string): string {
  const d = new Date(abertoEm);
  const mes = d.toLocaleDateString('pt-BR', { month: 'short' }).replace('.', '');
  return `${DIAS[d.getDay()]}, ${d.getDate()} ${mes}`;
}

/** Tira os dias ou semanas vazios do começo e do fim; se tudo estiver vazio, devolve como veio. */
export function semPontasVazias<T extends { receita: number; comandas: number }>(linhas: T[]): T[] {
  const cheia = (linha: T) => linha.receita !== 0 || linha.comandas !== 0;
  const inicio = linhas.findIndex(cheia);
  if (inicio < 0) return linhas;
  let fim = linhas.length;
  while (!cheia(linhas[fim - 1])) fim -= 1;
  return linhas.slice(inicio, fim);
}
