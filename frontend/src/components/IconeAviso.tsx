export type TipoAviso = 'perigo' | 'atencao' | 'info' | 'ok' | 'pagamento';

const CORES: Record<TipoAviso, string> = {
  perigo: 'bg-danger-soft text-danger',
  atencao: 'bg-orange-soft text-orange-dark',
  info: 'bg-brand-50 text-brand-700',
  ok: 'bg-success-soft text-success',
  pagamento: 'bg-brand-50 text-brand-700',
};

const DESENHOS: Record<TipoAviso, string> = {
  perigo: 'M12 9v4m0 4h.01M10.3 3.9 2.4 17.6A2 2 0 0 0 4.1 20.6h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z',
  atencao: 'M12 9v4m0 4h.01M10.3 3.9 2.4 17.6A2 2 0 0 0 4.1 20.6h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z',
  info: 'M12 11v5m0-8h.01M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z',
  ok: 'm5 12.5 4.5 4.5L19 7.5',
  pagamento: 'M3 9.5h18M7 14.5h3M5 5.5h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2Z',
};

/** Ícone no topo das janelas de pergunta e de resultado. */
export function IconeAviso({ tipo }: { tipo: TipoAviso }) {
  return (
    <span className={`janela-icone ${CORES[tipo]}`} aria-hidden="true">
      <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d={DESENHOS[tipo]} />
      </svg>
    </span>
  );
}
