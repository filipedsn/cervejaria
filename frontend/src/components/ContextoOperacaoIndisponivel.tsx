import { contextoIndisponivelTitulo } from '../lib/tenant-entry';

/**
 * Tela canônica para quando o contexto da operação não carrega (API com erro ou
 * aparelho sem rede). Substitui o antigo desvio para `/eventos`.
 */
export function ContextoOperacaoIndisponivel({ onRetry, fullScreen = true }: { onRetry: () => void; fullScreen?: boolean }) {
  const online = typeof navigator === 'undefined' ? true : navigator.onLine !== false;
  return (
    <div className={fullScreen ? 'min-h-screen flex items-center justify-center bg-canvas p-4' : 'flex items-center justify-center p-4'}>
      <div className="card mx-auto max-w-lg space-y-3 text-center" role="alert" data-testid="contexto-indisponivel">
        <h1 className="text-xl font-bold text-ink">{contextoIndisponivelTitulo(online)}</h1>
        <p className="text-sm text-ink-muted">
          {online
            ? 'O sistema não respondeu agora. Nada foi perdido: tente de novo em alguns segundos.'
            : 'Confira a internet do aparelho e tente de novo.'}
        </p>
        <button type="button" className="touch-btn-primary touch-btn-sm" onClick={onRetry}>
          Tentar de novo
        </button>
      </div>
    </div>
  );
}
