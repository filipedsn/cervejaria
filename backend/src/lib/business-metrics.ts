import { metrics } from '@opentelemetry/api';
import { getTelemetryContext } from './telemetry-context.js';
import { afterTransactionCommit } from './transaction-telemetry.js';

const meter = metrics.getMeter('quiver-tap-business');

const comandasFechadas = meter.createCounter('quiver.comandas.fechadas', {
  description: 'Comandas fechadas com pagamento',
});

const valorVendidoCentavos = meter.createCounter('quiver.vendas.valor_centavos', {
  description: 'Valor total vendido em centavos',
});

const tempoPreparoCozinhaMs = meter.createHistogram('quiver.cozinha.tempo_preparo_ms', {
  description: 'Tempo de preparo do pedido na cozinha',
  unit: 'ms',
});

const divergenciaCaixaCentavos = meter.createCounter('quiver.caixa.divergencia_centavos', {
  description: 'Divergencia absoluta no fechamento de caixa em centavos (0 quando o caixa bate)',
});

const fechamentosCaixa = meter.createCounter('quiver.caixa.fechamentos', {
  description: 'Caixas fechados; atributo quiver.caixa.com_divergencia = sim|nao',
});

const transacaoTotal = meter.createCounter('quiver.transacao.total', {
  description: 'Transacoes de negocio registradas',
});

const transacaoFailure = meter.createCounter('quiver.transacao.failure', {
  description: 'Falhas ao registrar transacoes de negocio',
});

function businessAttrs(tipo: string): Record<string, string> {
  const ctx = getTelemetryContext();
  const attrs: Record<string, string> = { 'quiver.evento.tipo': tipo };
  if (ctx?.slug) attrs['cervejaria.slug'] = ctx.slug;
  return attrs;
}

export function recordComandaFechada(valorCentavos: number, origem: 'cervejaria' | 'operacao'): void {
  const attrs = businessAttrs(`comanda_fechada_${origem}`);
  afterTransactionCommit(() => {
    comandasFechadas.add(1, attrs);
    if (valorCentavos > 0) valorVendidoCentavos.add(valorCentavos, attrs);
  });
}

export function recordTempoPreparoCozinha(durationMs: number): void {
  const attrs = businessAttrs('cozinha_preparo');
  afterTransactionCommit(() => tempoPreparoCozinhaMs.record(durationMs, attrs));
}

/**
 * Todo fechamento de caixa, com ou sem diferença. O fechamento sem diferença também conta:
 * é o denominador do SLO "divergência == 0 em fechamentos" (deploy/observability/sli-slo.yml)
 * e faz o campo de divergência existir no índice mesmo quando tudo bate (valor 0).
 */
export function recordFechamentoCaixa(divergenciaAbsCentavos: number): void {
  const divergencia = Math.max(0, Math.round(divergenciaAbsCentavos));
  const attrs = { ...businessAttrs('caixa_fechamento'), 'quiver.caixa.com_divergencia': divergencia > 0 ? 'sim' : 'nao' };
  afterTransactionCommit(() => {
    fechamentosCaixa.add(1, attrs);
    divergenciaCaixaCentavos.add(divergencia, attrs);
  });
}

export function recordTransacaoMetric(
  tipo: string,
  outcome: 'success' | 'failure',
  slug?: string,
): void {
  const attrs: Record<string, string> = {
    'quiver.evento.tipo': 'transacao',
    'quiver.transacao.tipo': tipo,
  };
  if (slug) attrs['cervejaria.slug'] = slug;
  transacaoTotal.add(1, attrs);
  if (outcome === 'failure') transacaoFailure.add(1, attrs);
}
