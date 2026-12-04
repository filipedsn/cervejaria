import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));

describe('integridade métricas de venda (TAP-201)', () => {
  it('venda avulsa não reemite counters após fecharComanda (evita 2×)', () => {
    const vendasSrc = readFileSync(join(here, '../routes/operacao/vendas.ts'), 'utf8');
    assert.equal(
      /recordVendaAvulsa\s*\(/.test(vendasSrc),
      false,
      'vendas.ts não deve chamar recordVendaAvulsa — fecharComanda já emite recordComandaFechada',
    );
    assert.equal(
      /from ['"].*business-metrics/.test(vendasSrc) && /recordVendaAvulsa/.test(vendasSrc),
      false,
    );
  });

  it('business-metrics não exporta recordVendaAvulsa', () => {
    const metricsSrc = readFileSync(join(here, 'business-metrics.ts'), 'utf8');
    assert.equal(/export function recordVendaAvulsa/.test(metricsSrc), false);
    assert.match(metricsSrc, /export function recordComandaFechada/);
  });
});
