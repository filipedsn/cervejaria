import { useRelativeUpdatedAt } from '../../hooks/useRelativeUpdatedAt';

interface RankingUpdatedAtProps {
  lastUpdatedAt?: number;
  /** Como a tela se atualiza, ex.: "atualiza a cada minuto". */
  ritmo?: string;
}

export function RankingUpdatedAt({ lastUpdatedAt, ritmo }: RankingUpdatedAtProps) {
  const updatedLabel = useRelativeUpdatedAt(lastUpdatedAt);

  return (
    <p aria-live="polite">
      {lastUpdatedAt ? `Atualizado ${updatedLabel}` : 'Aguardando dados'}
      {ritmo && <span className="max-sm:hidden"> · {ritmo}</span>}
    </p>
  );
}
