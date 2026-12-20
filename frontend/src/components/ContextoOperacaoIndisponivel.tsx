import { contextoIndisponivelTitulo } from '../lib/tenant-entry';
import { AvisoDeTela } from './AvisoDeTela';

const CLASSE_ACAO_DO_AVISO = 'touch-btn-primary w-full';

/**
 * Tela canônica para quando o contexto da operação não carrega (API com erro ou
 * aparelho sem rede). Substitui o antigo desvio para `/eventos`.
 */
export function ContextoOperacaoIndisponivel({ onRetry, fullScreen = true }: { onRetry: () => void; fullScreen?: boolean }) {
  const online = typeof navigator === 'undefined' ? true : navigator.onLine !== false;
  return (
    <div className={fullScreen ? 'min-h-screen flex items-center justify-center bg-canvas p-4' : 'flex items-center justify-center p-4'}>
      <AvisoDeTela
        icone={online ? 'perigo' : 'sem-rede'}
        titulo={contextoIndisponivelTitulo(online)}
        texto={online
          ? 'O sistema não respondeu agora. Nada foi perdido: tente de novo em alguns segundos.'
          : 'Confira a internet do aparelho e tente de novo.'}
        testId="contexto-indisponivel"
      >
        <button type="button" className={CLASSE_ACAO_DO_AVISO} onClick={onRetry}>
          Tentar de novo
        </button>
      </AvisoDeTela>
    </div>
  );
}
