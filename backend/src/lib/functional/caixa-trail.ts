import { setActionLabel, type ActionScope } from './action-scope.js';
import { resumoFechamentoCaixa, type ResumoFechamentoCaixa } from './frases-operacao.js';

/**
 * TAP-209 — campos filtráveis do fechamento de caixa (os alertas leem daqui).
 * Valores em reais (número), não em centavos. A frase vem da transação
 * CASH_REGISTER_CLOSED (transacao-log.ts → fraseFechamentoCaixa).
 */
export function registrarFechamentoCaixa(
  resumo: Parameters<typeof resumoFechamentoCaixa>[0],
  divergenciaCentavos: number,
  scope?: ActionScope,
): ResumoFechamentoCaixa {
  // A divergência vem do mesmo cálculo da métrica de negócio (recordFechamentoCaixa).
  const fechamento = { ...resumoFechamentoCaixa(resumo), divergenciaCentavos };
  setActionLabel('app.caixa.divergencia', divergenciaCentavos / 100, scope);
  setActionLabel('app.caixa.esperado', fechamento.esperadoCentavos / 100, scope);
  setActionLabel('app.caixa.contado', fechamento.contadoCentavos / 100, scope);
  setActionLabel('app.caixa.sem_contagem', fechamento.semContagem, scope);
  return fechamento;
}
