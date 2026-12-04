import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';
import { metrics } from '@opentelemetry/api';
import { AggregationTemporality, MeterProvider, MetricReader, type ResourceMetrics } from '@opentelemetry/sdk-metrics';

/** Leitor em memória: coleta sob demanda, sem exportar. */
class LeitorMemoria extends MetricReader {
  constructor() { super({ aggregationTemporalitySelector: () => AggregationTemporality.CUMULATIVE }); }
  protected async onForceFlush(): Promise<void> {}
  protected async onShutdown(): Promise<void> {}
}

const leitor = new LeitorMemoria();
let recordFechamentoCaixa: (centavos: number) => void;

function pontos(rm: ResourceMetrics, nome: string): Array<{ attrs: Record<string, unknown>; value: number }> {
  const m = rm.scopeMetrics.flatMap((s) => s.metrics).find((x) => x.descriptor.name === nome);
  return (m?.dataPoints ?? []).map((p) => ({ attrs: p.attributes as Record<string, unknown>, value: p.value as number }));
}

describe('métrica de fechamento de caixa (TAP-209)', () => {
  before(async () => {
    // O meter é obtido quando o módulo carrega: o provider global precisa existir antes.
    metrics.setGlobalMeterProvider(new MeterProvider({ readers: [leitor] }));
    ({ recordFechamentoCaixa } = await import('./business-metrics.js'));
  });

  it('registra todo fechamento, inclusive sem diferença, separado por com_divergencia', async () => {
    recordFechamentoCaixa(0);
    recordFechamentoCaixa(0);
    recordFechamentoCaixa(1250);
    recordFechamentoCaixa(-5); // valor inválido não vira divergência negativa

    const { resourceMetrics } = await leitor.collect();
    const fechamentos = pontos(resourceMetrics, 'quiver.caixa.fechamentos');
    const semDif = fechamentos.find((p) => p.attrs['quiver.caixa.com_divergencia'] === 'nao');
    const comDif = fechamentos.find((p) => p.attrs['quiver.caixa.com_divergencia'] === 'sim');
    assert.equal(semDif?.value, 3, 'dois fechamentos que bateram + o valor inválido tratado como 0');
    assert.equal(comDif?.value, 1);
    assert.equal(semDif?.attrs['quiver.evento.tipo'], 'caixa_fechamento');

    const divergencia = pontos(resourceMetrics, 'quiver.caixa.divergencia_centavos');
    assert.equal(divergencia.find((p) => p.attrs['quiver.caixa.com_divergencia'] === 'nao')?.value, 0, 'o campo existe com 0 quando o caixa bate');
    assert.equal(divergencia.find((p) => p.attrs['quiver.caixa.com_divergencia'] === 'sim')?.value, 1250);
  });
});
