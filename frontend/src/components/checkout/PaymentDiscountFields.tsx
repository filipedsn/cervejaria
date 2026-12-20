import { CurrencyInput } from '../CurrencyInput';
import { formatCurrency } from '../../lib/api';
import { moneyEquals, toCents } from '../../lib/currency';

export function PaymentDiscountFields({
  inputId,
  subtotal,
  discountValue,
  discountInput,
  onDiscountChange,
  total,
  disabled,
}: {
  inputId: string;
  subtotal: number;
  discountValue: number;
  discountInput: string;
  onDiscountChange: (value: string) => void;
  total: number;
  disabled?: boolean;
}) {
  return (
    <div className="rounded-2xl bg-surface-lighter px-3.5 py-3 space-y-2 text-sm">
      <div className="flex justify-between text-ink-muted">
        <span>Subtotal</span>
        <span className="tabular-nums">{formatCurrency(subtotal)}</span>
      </div>
      <div className="flex items-center justify-between gap-3">
        <label htmlFor={inputId} className="text-ink-muted shrink-0">
          Desconto
        </label>
        <CurrencyInput
          id={inputId}
          className="input !min-h-11 w-32 text-right tabular-nums !py-1.5"
          value={discountInput}
          onChange={onDiscountChange}
          disabled={disabled}
        />
      </div>
      <div className="flex justify-between font-semibold text-ink border-t border-line pt-2">
        <span>Total com desconto</span>
        <span className="tabular-nums">{formatCurrency(total)}</span>
      </div>
      {moneyEquals(discountValue, subtotal) && toCents(subtotal) > 0 && (
        <p className="text-xs text-success">Cortesia integral — não será necessário informar pagamento.</p>
      )}
    </div>
  );
}
