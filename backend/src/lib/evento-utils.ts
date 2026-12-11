export function isSerie(evento: { recorrencia: string; serieId: string | null }) {
  return evento.recorrencia === 'SEMANAL' && !evento.serieId;
}
