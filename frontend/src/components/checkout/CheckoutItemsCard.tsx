import type { ReactNode } from 'react';
import { formatCurrency } from '../../lib/api';

export function CheckoutItemsCard({
  children,
  empty,
  total,
  onAdd,
  addLabel = '+ Item',
  canAdd = true,
}: {
  children?: ReactNode;
  empty: boolean;
  total: number;
  onAdd?: () => void;
  addLabel?: string;
  canAdd?: boolean;
}) {
  return (
    <div className="card space-y-3">
      <h2 className="font-bold">Itens</h2>
      {canAdd && onAdd && (
        <button type="button" className={`${empty ? 'touch-btn-primary' : 'touch-btn-soft'} w-full`} onClick={onAdd}>
          {addLabel}
        </button>
      )}
      {empty ? (
        <p className="py-4 text-center text-sm text-ink-muted">Adicione itens para vender</p>
      ) : (
        <div className="divide-y divide-line">{children}</div>
      )}
      <div className="flex items-center justify-between border-t border-line pt-3">
        <span className="text-sm font-medium text-ink-muted">Total</span>
        <span className="text-2xl font-bold tabular-nums">{formatCurrency(total)}</span>
      </div>
    </div>
  );
}
