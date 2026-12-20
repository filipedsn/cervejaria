import { Link } from 'react-router-dom';
import { IconSair, IconTelaCheia } from '../NavIcons';

interface RankingToolbarActionsProps {
  exitTo: string;
  exitLabel?: string;
  isNativeFullscreen: boolean;
  onToggleNativeFullscreen: () => void;
}

export function RankingToolbarActions({
  exitTo,
  exitLabel = 'Sair da tela cheia',
  isNativeFullscreen,
  onToggleNativeFullscreen,
}: RankingToolbarActionsProps) {
  return (
    <div className="tap-champions-acoes">
      <button
        type="button"
        className="tv-botao tv-botao--icone"
        onClick={onToggleNativeFullscreen}
        aria-label={isNativeFullscreen ? 'Sair da tela cheia do navegador' : 'Tela cheia do navegador'}
        title={isNativeFullscreen ? 'Sair da tela cheia' : 'Tela cheia'}
      >
        <IconTelaCheia ativa={isNativeFullscreen} />
      </button>
      <Link to={exitTo} className="tv-botao tv-botao--icone tv-botao--sair" aria-label={exitLabel} title={exitLabel}>
        <IconSair />
      </Link>
    </div>
  );
}
