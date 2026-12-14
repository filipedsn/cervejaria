import { Component, type ErrorInfo, type ReactNode } from 'react';
import { trackUiError } from '../lib/audit-tracker';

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
        <div className="p-6 text-center text-danger" role="alert">
          <p className="font-medium">Algo deu errado nesta tela.</p>
          <p className="mt-2 text-sm text-ink-muted">Recarregue a página ou volte ao menu.</p>
          <button
            type="button"
            className="mt-4 rounded-xl bg-brand-600 px-4 py-2 text-on-brand"
            data-audit="error-boundary-reload"
            onClick={() => window.location.reload()}
          >
            Recarregar
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}
