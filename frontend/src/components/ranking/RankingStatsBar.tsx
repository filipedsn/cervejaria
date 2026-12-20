import { formatLiters } from '../../lib/api';
import type { RankingTvStats } from '../../lib/ranking-tv-stats';

/** Participantes, total e diferença para o 2º. O consumo do líder já está no pódio. */
export function RankingStatsBar({ stats }: { stats: RankingTvStats }) {
  return (
    <div className="tap-champions-stats" role="region" aria-label="Indicadores do ranking">
      <p><strong>{stats.participants}</strong> participantes</p>
      <p><strong>{formatLiters(stats.totalMl)}</strong> consumidos</p>
      {stats.gapMl != null && stats.gapMl > 0 && (
        <p><strong>{formatLiters(stats.gapMl)}</strong> <span className="max-sm:hidden">de diferença </span>do 1º para o 2º</p>
      )}
    </div>
  );
}
