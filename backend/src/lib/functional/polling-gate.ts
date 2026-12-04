/**
 * TAP-209 — consultas de atualização automática (polling) na trilha funcional.
 *
 * Telas como a fila da cozinha, o ranking na TV e o portal do cliente consultam
 * a API a cada poucos segundos. Antes essas leituras não geravam documento: o
 * suporte não via no Kibana quem estava com a tela aberta. Agora geram um
 * documento por pessoa + empresa + rota a cada janela (10 min), com a contagem
 * das repetições omitidas desde o registro anterior. Consulta que falhou
 * (status >= 400) sempre gera documento e não reinicia a janela.
 *
 * O estado fica em memória do processo (Map com limite de chaves): reiniciar a
 * API só antecipa um registro, não perde nenhum.
 */

export const POLLING_WINDOW_MS = 10 * 60_000;
const MAX_KEYS = 5000;

/** Leituras de atualização automática: rota GET com um destes prefixos. */
export const POLLING_GET_PREFIXES = [
  '/api/operacao/cozinha',
  '/api/pedidos/eventos/',
  '/api/ranking/',
  '/api/public/cliente/',
] as const;

export function isPollingGet(url: string, method?: string): boolean {
  return (method ?? 'GET').toUpperCase() === 'GET' && POLLING_GET_PREFIXES.some((p) => url.startsWith(p));
}

export type PollingDecision = { emit: boolean; omitidas: number };

export function createPollingGate(windowMs = POLLING_WINDOW_MS, now: () => number = Date.now) {
  const entries = new Map<string, { emittedAt: number; omitidas: number }>();
  return {
    decide(key: string, failed: boolean): PollingDecision {
      const t = now();
      const entry = entries.get(key);
      if (failed) return { emit: true, omitidas: entry?.omitidas ?? 0 };
      if (entry && t - entry.emittedAt < windowMs) {
        entry.omitidas += 1;
        return { emit: false, omitidas: entry.omitidas };
      }
      const omitidas = entry?.omitidas ?? 0;
      entries.delete(key);
      entries.set(key, { emittedAt: t, omitidas: 0 });
      if (entries.size > MAX_KEYS) {
        const oldest = entries.keys().next().value;
        if (oldest !== undefined) entries.delete(oldest);
      }
      return { emit: true, omitidas };
    },
    size: () => entries.size,
  };
}

export const pollingGate = createPollingGate();

export function pollingKey(p: { empresa?: string | null; actorType?: string; actorId?: string | null; method: string; route: string }): string {
  return `${p.empresa ?? '-'}|${p.actorType ?? 'anonymous'}:${p.actorId ?? '-'}|${p.method.toUpperCase()} ${p.route}`;
}

export function frasePolling(acao: string, omitidas: number): string {
  const minutos = Math.round(POLLING_WINDOW_MS / 60_000);
  return omitidas > 0
    ? `${acao} · atualização automática da tela (registrada 1× a cada ${minutos} min; ${omitidas} repetição(ões) omitida(s) desde o registro anterior)`
    : `${acao} · atualização automática da tela (registrada 1× a cada ${minutos} min)`;
}
