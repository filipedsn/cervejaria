/**
 * TAP-209 — texto do Telegram a partir das linhas das regras ES|QL.
 *
 * As regras de backend/scripts/obs/kibana-alerts.ts gravam no documento do alerta o campo `rows`
 * com `{{context.hits}}` (JSON): uma linha por alerta quando a regra agrupa por linha (bar, ação…),
 * ou todas as linhas quando agrupa tudo. Aqui cada regra vira frases curtas para quem opera.
 */
import { ACTION_LABELS } from './functional/field-dictionary.js';

export type AlertRow = Record<string, unknown>;

/** Lê `rows` do documento do alerta: objeto único, lista, ou JSON em texto. Nunca lança. */
export function parseAlertRows(raw: unknown): AlertRow[] {
  const source = raw && typeof raw === 'object' ? (raw as Record<string, unknown>).rows : undefined;
  let value: unknown = source;
  if (typeof source === 'string') {
    const text = source.trim();
    if (!text) return [];
    try {
      value = JSON.parse(text.startsWith('{') && text.includes('},{') ? `[${text}]` : text);
    } catch {
      return [];
    }
  }
  const list = Array.isArray(value) ? value : value ? [value] : [];
  return list
    .map((hit) => {
      if (!hit || typeof hit !== 'object') return undefined;
      const rec = hit as Record<string, unknown>;
      const src = rec._source && typeof rec._source === 'object' ? rec._source : rec;
      return src as AlertRow;
    })
    .filter((row): row is AlertRow => Boolean(row));
}

/** "acao-5xx" a partir de "quiver-tap-acao-5xx-prd". */
export function ruleBaseName(ruleName?: string): string {
  return (ruleName ?? '').trim().toLowerCase().replace(/^quiver-tap-/, '').replace(/-(prd|dev)$/, '');
}

function text(value: unknown): string | undefined {
  if (value === null || value === undefined) return undefined;
  if (Array.isArray(value)) return value.map(text).filter(Boolean).join(', ') || undefined;
  const s = String(value).trim();
  return s && s !== 'null' ? s : undefined;
}

function num(value: unknown): number | undefined {
  const n = typeof value === 'number' ? value : Number(text(value));
  return Number.isFinite(n) ? n : undefined;
}

export function actionLabel(name: unknown): string {
  const key = text(name);
  if (!key) return 'Ação não identificada';
  const label = ACTION_LABELS[key];
  return label ? `${label} (${key})` : key;
}

function bar(row: AlertRow): string {
  return text(row.bar) ?? 'empresa não identificada';
}

export function horaBr(value: unknown): string | undefined {
  const raw = text(value);
  if (!raw) return undefined;
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) return raw;
  return date.toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' });
}

function dataHoraBr(value: unknown): string | undefined {
  const raw = text(value);
  if (!raw) return undefined;
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) return raw;
  return date.toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
}

export function reais(value: unknown): string | undefined {
  const n = num(value);
  // pt-BR com separador de milhar: "R$ 2.367,00" (o Intl usa espaço não separável depois do R$).
  return n === undefined ? undefined : n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }).replace(/\u00a0/g, ' ');
}

const line = (label: string, value: string | number | undefined) => (value === undefined || value === '' ? [] : [`${label}: ${value}`]);

type RowFormatter = (row: AlertRow) => string[];

const ROW_DETAILS: Record<string, RowFormatter> = {
  'acao-5xx': (r) => [
    ...line('Empresa', bar(r)),
    ...line('Ação', actionLabel(r.acao)),
    ...line('Vezes', `${num(r.vezes) ?? '?'} (${num(r.pessoas) ?? '?'} pessoa(s))`),
    ...line('Tipo do erro', text(r.erro)),
    ...line('Última vez', horaBr(r.ultimo)),
    ...line('Exemplo', text(r.exemplo)),
  ],
  'recusa-em-serie': (r) => [
    ...line('Empresa', bar(r)),
    ...line('Ação', actionLabel(r.acao)),
    ...line('Recusas', `${num(r.vezes) ?? '?'} em 15 min, por ${num(r.pessoas) ?? '?'} pessoas`),
    ...line('Motivo', text(r.motivo)),
    ...line('Exemplo', text(r.exemplo)),
  ],
  'bar-parado': (r) => [
    ...line('Empresa', bar(r)),
    ...line('Última ação da equipe', dataHoraBr(r.ultimo)),
    ...line('Ações na mesma noite da semana passada', num(r.acoes_semana_passada)),
  ],
  'cozinha-atrasada': (r) => [
    ...line('Empresa', bar(r)),
    ...line('Setor', text(r.setor)),
    ...line('Pedidos com mais de 25 min', num(r.pedidos)),
    ...line('Pior tempo', num(r.pior_min) === undefined ? undefined : `${num(r.pior_min)} min (média ${num(r.media_min) ?? '?'} min)`),
  ],
  'caixa-esquecido': (r) => [
    ...line('Empresa', bar(r)),
    ...line('Aberto em', dataHoraBr(r.aberto_em)),
    ...line('Aberto há', num(r.horas) === undefined ? undefined : `${num(r.horas)} horas`),
  ],
  'caixa-divergencia': (r) => {
    const semContagem = num(r.sem_contagem) === 1 || text(r.sem_contagem) === 'true';
    return [
      ...line('Empresa', bar(r)),
      ...(semContagem
        ? ['Fechado SEM CONTAGEM: nenhum valor foi contado, então não houve conferência.', ...line('Esperado no caixa', reais(r.esperado ?? r.diferenca))]
        : [...line('Diferença', reais(r.diferenca)), ...line('Esperado', reais(r.esperado)), ...line('Contado', reais(r.contado))]),
      ...line('Fechado às', horaBr(r.fechado_em)),
    ];
  },
  'cpu-alta': (r) => line('Uso médio da CPU', num(r.uso_pct) === undefined ? undefined : `${num(r.uso_pct)}%`),
  'memoria-alta': (r) => line('Memória em uso', num(r.uso_pct) === undefined ? undefined : `${num(r.uso_pct)}%`),
  'rede-alta': (r) => [
    ...line('Entrada', num(r.entrada_mbps) === undefined ? undefined : `${num(r.entrada_mbps)} Mbit/s`),
    ...line('Saída', num(r.saida_mbps) === undefined ? undefined : `${num(r.saida_mbps)} Mbit/s`),
  ],
  'api-ready-down': (r) => [
    ...line('Checagens com falha', `${num(r.falhas) ?? '?'} de ${num(r.checagens) ?? '?'} seguidas`),
    ...line('Erro', text(r.erro)),
  ],
  'public-ready-down': (r) => ROW_DETAILS['api-ready-down']!(r),
  'trilha-parou': (r) => line('Escritas na API em 30 min sem registro na trilha', num(r.total)),
};

/** Linhas de detalhe para o Telegram; vazio quando a regra não tem formatador ou não há linhas. */
export function rowDetailLines(ruleName: string | undefined, rows: AlertRow[]): string[] {
  const format = ROW_DETAILS[ruleBaseName(ruleName)];
  if (!format || rows.length === 0) return [];
  const shown = rows.slice(0, 5);
  const out: string[] = [];
  shown.forEach((row, index) => {
    if (index > 0) out.push('—');
    out.push(...format(row));
  });
  if (rows.length > shown.length) out.push(`… e mais ${rows.length - shown.length}`);
  return out;
}

/** Aviso curto de abertura/fechamento de caixa (regra caixa-movimento). */
export function formatCaixaMovimento(rows: AlertRow[], environment: string): string {
  const row = rows[0];
  if (!row) return '';
  const abriu = text(row.acao) === 'caixa.abrir';
  const head = `${abriu ? '🟢 Caixa aberto' : '⚪ Caixa fechado'} — ${bar(row)}`;
  const detalhe = [horaBr(row.quando) ? `Às ${horaBr(row.quando)}` : undefined, text(row.resumo)].filter(Boolean).join(' · ');
  return [head, detalhe, `Ambiente: ${environment}`].filter(Boolean).join('\n');
}
