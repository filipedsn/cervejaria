import { Component, type ErrorInfo, type ReactNode } from 'react';
import { trackUiError } from '../lib/audit-tracker';
import { AvisoDeTela } from './AvisoDeTela';

type Props = { children: ReactNode; fallback?: ReactNode };

type State = { error: Error | null };

export class AuditErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    trackUiError(
      error.message,
      error.stack,
      {
        handled: false,
        kind: 'ui_bug',
        scenario: 'react_boundary',
        boundary: true,
        componentStack: info.componentStack?.slice(0, 1500),
      },
      error.name,
      'react.boundary',
    );
  }

  render(): ReactNode {
    if (this.state.error) {
      if (this.props.fallback) return this.props.fallback;
      return (
        <div className="p-4">
          <AvisoDeTela icone="perigo" nivel="p" titulo="Algo deu errado nesta tela." texto="Recarregue a página ou volte ao menu.">
            <button
              type="button"
              className="touch-btn-primary w-full"
              data-audit="error-boundary-reload"
              onClick={() => window.location.reload()}
            >
              Recarregar
            </button>
          </AvisoDeTela>
        </div>
      );
    }
    return this.props.children;
  }
}
