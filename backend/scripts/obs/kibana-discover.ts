/**
 * TAP-209 — buscas salvas do Discover sobre a trilha funcional (data view quiver-tap-functional-<ns>):
 *   - "Operação ao vivo": 6 abas por pergunta de quem opera. Cerca de 90% dos documentos são consultas
 *     automáticas das telas; a aba principal mostra só o que muda algo (método diferente de GET).
 *   - "Trilha funcional — ações": a lista usada pelos dashboards Operação e Atendimento.
 * Antes ficavam só no Kibana de PRD (criadas à mão em 2026-12-04). Aplicar: kibana-dashboards-apply.ts,
 * antes dos dashboards, que dependem da segunda.
 */
import type { Ns } from './kibana-dashboards.js';

export type DiscoverSession = {
  id: string;
  attributes: { title: string; description?: string; tabs: Array<{ id: string; label: string; attributes: Record<string, unknown> }> };
  references: Array<{ id: string; name: string; type: 'index-pattern' }>;
};

export const dataViewId = (ns: Ns) => `quiver-tap-functional-${ns}`;
export const AO_VIVO_ID = (ns: Ns) => `quiver-tap-operacao-ao-vivo-${ns}`;
export const ACOES_ID = (ns: Ns) => `quiver-tap-functional-${ns}-acoes`;

const INDEX_REF = 'kibanaSavedObjectMeta.searchSourceJSON.index';
const NAO_LEITURA = 'not attributes.http.request.method : "GET"';
const searchSource = (query: string) => ({
  searchSourceJSON: JSON.stringify({ query: { query, language: 'kuery' }, filter: [], indexRefName: INDEX_REF }),
});
const references = (ns: Ns): DiscoverSession['references'] => [{ id: dataViewId(ns), name: INDEX_REF, type: 'index-pattern' }];

/** Comum às abas da "Operação ao vivo": 6 h, atualiza a cada 30 s, linhas com altura automática. */
const aba = (query: string, columns: string[], extra: Record<string, unknown> = {}) => ({
  columns,
  sort: [['@timestamp', 'desc']],
  grid: { columns: { '@timestamp': { width: 170 }, 'attributes.empresa.name': { width: 190 }, 'attributes.app.action.result': { width: 110 } } },
  rowHeight: -1,
  headerRowHeight: 2,
  sampleSize: 500,
  hideChart: false,
  isTextBasedQuery: false,
  timeRestore: true,
  timeRange: { from: 'now-6h', to: 'now' },
  refreshInterval: { pause: false, value: 30_000 },
  ...extra,
  kibanaSavedObjectMeta: searchSource(query),
});

/** Abas da "Operação ao vivo": id, rótulo e consulta KQL (usadas também para validar nos dados reais). */
export const ABAS_AO_VIVO = [
  { id: 'ao-vivo', label: 'Operação ao vivo', query: NAO_LEITURA,
    columns: ['attributes.empresa.name', 'attributes.app.summary', 'attributes.ui.screen', 'attributes.user.name', 'attributes.app.action.result'],
    extra: { breakdownField: 'attributes.empresa.name' } },
  { id: 'caixas', label: 'Caixas', query: `attributes.app.action.name : caixa.* and ${NAO_LEITURA}`,
    columns: ['attributes.empresa.name', 'attributes.app.summary', 'attributes.user.name', 'attributes.app.caixa.divergencia', 'attributes.app.action.result'] },
  { id: 'cozinha', label: 'Cozinha e bar', query: `attributes.app.action.name : cozinha.* and ${NAO_LEITURA}`,
    columns: ['attributes.empresa.name', 'attributes.app.summary', 'attributes.app.pedido.tempo_preparo_min', 'attributes.user.name'] },
  { id: 'erros', label: 'Deu errado', query: 'not attributes.app.action.result : "accepted"',
    columns: ['attributes.empresa.name', 'attributes.app.summary', 'attributes.app.action.name', 'attributes.app.erro.tipo', 'attributes.http.response.status_code', 'attributes.ui.screen', 'attributes.user.name'],
    extra: { breakdownField: 'attributes.app.action.result' } },
  { id: 'cancelamentos', label: 'Cancelamentos', query: 'attributes.app.cancelamento.tipo : *',
    columns: ['attributes.empresa.name', 'attributes.app.summary', 'attributes.app.cancelamento.tipo', 'attributes.app.cancelamento.motivo', 'attributes.app.cancelamento.valor_retirado', 'attributes.user.name'] },
  { id: 'tudo', label: 'Tudo (com consultas)', query: '',
    columns: ['attributes.empresa.name', 'attributes.app.action.name', 'attributes.app.summary', 'attributes.ui.screen', 'attributes.user.name', 'attributes.app.action.result'] },
] as const;

export function discoverSessions(ns: Ns): DiscoverSession[] {
  const NS = ns.toUpperCase();
  return [
    {
      id: AO_VIVO_ID(ns),
      attributes: {
        title: `Operação ao vivo — ${NS}`,
        description: 'Acompanhar quem está operando: ações que mudam algo (abrir/fechar caixa e comanda, lançar itens, cozinha, estoque), problemas e cancelamentos. Consultas automáticas das telas ficam só na aba "Tudo". Atualiza a cada 30 s.',
        tabs: ABAS_AO_VIVO.map((t) => ({ id: t.id, label: t.label, attributes: aba(t.query, [...t.columns], 'extra' in t ? t.extra : {}) })),
      },
      references: references(ns),
    },
    {
      id: ACOES_ID(ns),
      attributes: {
        title: `Trilha funcional ${NS} — ações`,
        tabs: [{
          id: '3e28a38d-b92e-5ab4-8053-80d46550fbc3',
          label: 'Untitled',
          attributes: {
            columns: ['attributes.app.action.name', 'attributes.app.action.result', 'attributes.ui.screen', 'attributes.user.email', 'attributes.app.summary', 'attributes.empresa.name'],
            sort: [['@timestamp', 'desc']],
            kibanaSavedObjectMeta: searchSource(''),
          },
        }],
      },
      references: references(ns),
    },
  ];
}

/** Campos que as buscas mostram (colunas e quebra do gráfico). */
export function discoverFields(ns: Ns): string[] {
  const out = new Set<string>();
  for (const s of discoverSessions(ns)) {
    for (const t of s.attributes.tabs) {
      for (const c of (t.attributes.columns as string[]) ?? []) out.add(c);
      if (typeof t.attributes.breakdownField === 'string') out.add(t.attributes.breakdownField);
    }
  }
  return [...out];
}

/** Corpo do _import do Kibana (ndjson, um objeto por linha). */
export function discoverNdjson(ns: Ns): string {
  return discoverSessions(ns).map((s) => JSON.stringify({ type: 'search', ...s })).join('\n') + '\n';
}
