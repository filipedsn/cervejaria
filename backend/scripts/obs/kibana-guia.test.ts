/**
 * TAP-209 — guia "Como investigar": não pode ficar diferente do dicionário, nem levar a outro ambiente,
 * nem quebrar o link no Markdown do Kibana.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { FIELD_DICTIONARY } from '../../src/lib/functional/field-dictionary.js';
import { dashboards } from './kibana-dashboards.js';
import { GUIA_DOC } from './functional-dictionary.js';
import { apmTraceLink, COLE, esqlLink, guiaConsultas, renderGuiaDoc } from './kibana-guia.js';

const textoGuia = (ns: 'dev' | 'prd') => {
  const d = dashboards(ns).find((x) => x.id === `quiver-tap-guia-${ns}`)!;
  return (d.body.panels as Array<{ type: string; config: { content?: string } }>).filter((p) => p.type === 'markdown').map((p) => p.config.content!).join('\n');
};

describe('guia: como investigar (TAP-209)', () => {
  for (const ns of ['dev', 'prd'] as const) {
    it(`${ns}: explica todos os campos do dicionário`, () => {
      const texto = textoGuia(ns);
      const faltam = FIELD_DICTIONARY.filter((f) => !texto.includes(`\`${f.field}\``)).map((f) => f.field);
      assert.deepEqual(faltam, []);
    });

    it(`${ns}: links e consultas só do próprio ambiente`, () => {
      const outro = ns === 'dev' ? 'prd' : 'dev';
      const texto = decodeURIComponent(textoGuia(ns));
      assert.ok(!texto.includes(`-${outro}`) && !texto.includes(`otel-${outro}`), 'cita o outro ambiente');
      for (const q of Object.values(guiaConsultas(ns))) assert.ok(q.includes(`"${COLE}"`) && q.includes(`otel-${ns}`), q);
    });

    it(`${ns}: links do Markdown sem parêntese solto (o Kibana cortaria o link)`, () => {
      for (const m of textoGuia(ns).matchAll(/\]\(([^)]*)\)/g)) {
        assert.ok(m[1]!.startsWith('/app/'), m[1]);
        assert.doesNotMatch(m[1]!, /[\s()'"]/, m[1]);
      }
    });
  }

  for (const ns of ['dev', 'prd'] as const) {
    it(`${ns}: a receita 2 leva ao waterfall do APM com o trace_id a colar`, () => {
      assert.ok(textoGuia(ns).includes(`](${apmTraceLink(COLE)})`));
    });
  }

  it('o link do APM usa a rota de link do Kibana, com o período', () => {
    assert.equal(apmTraceLink('abc'), '/app/apm/link-to/trace/abc?rangeFrom=now-7d&rangeTo=now');
  });

  it('o link ES|QL leva a consulta inteira', () => {
    const q = 'FROM x | WHERE a == "b" | KEEP c';
    const url = decodeURIComponent(esqlLink(q));
    assert.ok(url.includes(`esql:'${q}'`), url);
    assert.ok(url.includes('time:(from:now-7d,to:now)'));
  });

  it('a página do repositório está atualizada (gere com functional-dictionary.ts md)', () => {
    // No Windows o git pode trocar o fim de linha por CRLF ao baixar o arquivo.
    assert.equal(readFileSync(GUIA_DOC, 'utf8').replace(/\r\n/g, '\n'), renderGuiaDoc());
  });
});
