import { useEffect, useId, useState } from 'react';
import { IconCartao, IconDinheiro, IconPix } from './NavIcons';
import { Modal } from './Modal';
import { CurrencyInput } from './CurrencyInput';
import { formatCurrency } from '../lib/api';
import { PAYMENT_LABELS } from '../types';
import { parseCurrencyInput, formatCurrencyInputFromNumber, toCents, moneyEquals } from '../lib/currency';

export type PaymentFormRow = {
  forma: 'DINHEIRO' | 'PIX' | 'CARTAO';
  tipoCartao?: 'DEBITO' | 'CREDITO';
  valor: string;
};

const PAYMENT_FORMS: PaymentFormRow['forma'][] = ['PIX', 'DINHEIRO', 'CARTAO'];
const ICONE_DA_FORMA = { PIX: IconPix, DINHEIRO: IconDinheiro, CARTAO: IconCartao } as const;

export function toPaymentForma(row: PaymentFormRow): 'DINHEIRO' | 'PIX' | 'CARTAO_DEBITO' | 'CARTAO_CREDITO' {
  if (row.forma === 'CARTAO') {
    return row.tipoCartao === 'CREDITO' ? 'CARTAO_CREDITO' : 'CARTAO_DEBITO';
  }
  return row.forma;
}

export function isPaymentFormValid(form: PaymentFormRow[]) {
  return form.every((row) => row.forma !== 'CARTAO' || row.tipoCartao != null);
}

export function paymentSummary(form: PaymentFormRow[], total: number) {
  const informed = form.reduce((s, p) => s + parseCurrencyInput(p.valor), 0);
  const diff = total - informed;
  return {
    informed,
    remaining: diff,
    // Só equilibrado com diff exato em centavos (backend exige centavos exatos).
    isBalanced: toCents(diff) === 0,
  };
}

export function createDefaultPaymentForm(total: number): PaymentFormRow[] {
  if (toCents(total) <= 0) return [];
  return [{ forma: 'PIX', valor: formatCurrencyInputFromNumber(total) }];
}

/** Sync do formulário com pagamento único cobrindo o total — compara centavos, não float. */
export function syncCoveringPaymentForm(prev: PaymentFormRow[], total: number): PaymentFormRow[] {
  if (toCents(total) <= 0) return prev.length === 0 ? prev : [];
  if (prev.length === 0) return createDefaultPaymentForm(total);
  if (prev.length !== 1) return prev;
  const atual = parseCurrencyInput(prev[0].valor);
  if (moneyEquals(atual, total)) return prev;
  return [{ ...prev[0], valor: formatCurrencyInputFromNumber(total) }];
}

type PaymentStep = 'form' | 'confirm' | 'defer-confirm';

export function PaymentFormModal({
  open,
  onClose,
  title,
  totalLabel = 'Total',
  total,
  paymentForm,
  setPaymentForm,
  onConfirm,
  isPending,
  confirmMessage = 'A comanda será fechada e não poderá ser editada.',
  headerExtra,
  deferLabel,
  deferConfirmation,
  onConfirmDefer,
  deferDisabled = false,
  allowPartial = false,
  secondaryAction,
  emptyHint,
  totalNoTopo = true,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  totalLabel?: string;
  total: number;
  paymentForm: PaymentFormRow[];
  setPaymentForm: React.Dispatch<React.SetStateAction<PaymentFormRow[]>>;
  onConfirm: () => void;
  isPending: boolean;
  confirmMessage?: string;
  headerExtra?: React.ReactNode;
  deferLabel?: string;
  deferConfirmation?: React.ReactNode;
  onConfirmDefer?: () => void;
  deferDisabled?: boolean;
  allowPartial?: boolean;
  secondaryAction?: React.ReactNode;
  /** Total zero não é cortesia: mostra esta dica e bloqueia a revisão (ex.: nenhum item escolhido). */
  emptyHint?: string;
  /** O valor a pagar abre a janela; em "Pagar itens" ele vem depois da lista de itens. */
  totalNoTopo?: boolean;
}) {
  const [step, setStep] = useState<PaymentStep>('form');
  const idDoCampo = useId();
  const isEmpty = Boolean(emptyHint) && toCents(total) <= 0;
  const isCourtesy = !isEmpty && toCents(total) <= 0;
  const { informed, remaining, isBalanced } = paymentSummary(paymentForm, total);
  const progress = total > 0 ? Math.min(100, (informed / total) * 100) : 100;
  const canReview = isEmpty
    ? false
    : isCourtesy
    ? paymentForm.length === 0
    : paymentForm.length > 0 &&
      (isBalanced || (allowPartial && informed > 0 && informed < total && remaining > 0)) &&
      isPaymentFormValid(paymentForm);
  const amountToConfirm = allowPartial ? informed : total;

  useEffect(() => {
    if (!open) setStep('form');
  }, [open]);

  const handleClose = () => {
    if (isPending) return;
    setStep('form');
    onClose();
  };

  const updateRow = (index: number, patch: Partial<PaymentFormRow>) => {
    setPaymentForm((rows) => rows.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  };

  const removeRow = (index: number) => {
    setPaymentForm((rows) => rows.filter((_, i) => i !== index));
  };

  const fillRemaining = (index: number) => {
    const others = paymentForm.reduce(
      (s, p, j) => (j === index ? s : s + parseCurrencyInput(p.valor)),
      0,
    );
    const rest = Math.max(0, total - others);
    updateRow(index, { valor: rest > 0 ? formatCurrencyInputFromNumber(rest) : '' });
  };

  const addSplit = () => {
    const usedForms = new Set(paymentForm.map((p) => p.forma));
    const nextForm = PAYMENT_FORMS.find((f) => !usedForms.has(f)) ?? 'DINHEIRO';
    const rest = Math.max(0, remaining);
    setPaymentForm([
      ...paymentForm,
      {
        forma: nextForm,
        valor: rest > 0 ? formatCurrencyInputFromNumber(rest) : '',
        tipoCartao: nextForm === 'CARTAO' ? 'DEBITO' : undefined,
      },
    ]);
  };

  const modalTitle = step === 'form'
    ? title
    : step === 'defer-confirm'
      ? 'Confirmar conta pendente'
      : isCourtesy
        ? 'Confirmar cortesia?'
        : 'Confirmar pagamento?';

  return (
    <Modal
      open={open}
      onClose={handleClose}
      title={modalTitle}
      aviso={step === 'form' ? undefined : step === 'defer-confirm' ? 'atencao' : 'pagamento'}
      hideHeaderClose
      closeOnBackdrop={false}
      footer={
        step === 'confirm' ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <button
              type="button"
              className="touch-btn-orange w-full min-h-14"
              disabled={isPending}
              onClick={() => setStep('form')}
            >
              Voltar
            </button>
            <button
              type="button"
              className="touch-btn-primary w-full min-h-14"
              disabled={isPending}
              onClick={onConfirm}
            >
              {isPending
                ? 'Processando...'
                : isCourtesy
                  ? 'Concluir cortesia'
                  : `${allowPartial ? 'Registrar recebimento' : 'Efetuar pagamento'} · ${formatCurrency(amountToConfirm)}`}
            </button>
          </div>
        ) : step === 'defer-confirm' ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <button type="button" className="touch-btn-orange w-full min-h-14" disabled={isPending} onClick={() => setStep('form')}>
              Voltar
            </button>
            <button type="button" className="touch-btn-primary botao-pendencia w-full min-h-14" disabled={isPending} onClick={onConfirmDefer}>
              {isPending ? 'Processando...' : 'Confirmar pendência'}
            </button>
          </div>
        ) : (
          <div className="space-y-2">
            <button
              type="button"
              className="touch-btn-primary w-full min-h-14"
              onClick={() => setStep('confirm')}
              disabled={isPending || !canReview}
            >
              {isCourtesy ? 'Revisar cortesia' : `Revisar ${allowPartial ? 'recebimento' : 'pagamento'} · ${formatCurrency(amountToConfirm)}`}
            </button>
            {(onConfirmDefer && deferLabel) || secondaryAction ? (
              <div className="grid grid-cols-2 gap-2">
                {onConfirmDefer && deferLabel && (
                  <button
                    type="button"
                    className="touch-btn-secondary w-full min-h-14"
                    disabled={isPending || deferDisabled}
                    onClick={() => setStep('defer-confirm')}
                  >
                    {deferLabel}
                  </button>
                )}
                {secondaryAction}
              </div>
            ) : null}
            <button
              type="button"
              className="touch-btn-orange w-full min-h-14"
              disabled={isPending}
              onClick={handleClose}
            >
              Fechar
            </button>
          </div>
        )
      }
    >
      {step === 'form' ? (
        <div className="space-y-5">
          {!totalNoTopo && headerExtra}

          <div className="text-center">
            <p className="text-4xl font-extrabold tracking-tight text-ink tabular-nums">{formatCurrency(total)}</p>
            <p className="mt-1 text-sm text-ink-muted">{totalLabel}</p>
          </div>

          {totalNoTopo && headerExtra}

          {isEmpty ? (
            <p className="rounded-xl bg-surface-lighter border border-line p-4 text-center text-sm text-ink-muted">{emptyHint}</p>
          ) : isCourtesy ? (
            <div className="rounded-xl bg-surface-lighter border border-line p-4 text-center space-y-1">
              <p className="font-semibold text-success">Cortesia — sem pagamento</p>
              <p className="text-sm text-ink-muted">O desconto cobre o valor integral da venda.</p>
            </div>
          ) : null}

          {!isCourtesy && !isEmpty && <div className="space-y-3">
            <p className="text-xs font-semibold uppercase tracking-wide text-ink-muted">
              {paymentForm.length > 1 ? 'Dividir pagamento' : 'Forma de pagamento'}
            </p>

            {paymentForm.map((row, i) => (
              <div key={i} className={paymentForm.length > 1 ? 'rounded-2xl border border-line bg-surface p-3 space-y-3' : 'space-y-3'}>
                {paymentForm.length > 1 && (
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-ink-faint">Pagamento {i + 1}</span>
                    <button
                      type="button"
                      onClick={() => removeRow(i)}
                      className="touch-btn-secondary touch-btn-sm shrink-0"
                    >
                      Remover
                    </button>
                  </div>
                )}

                <div className="grid grid-cols-3 gap-2">
                  {PAYMENT_FORMS.map((forma) => (
                    <button
                      key={forma}
                      type="button"
                      onClick={() =>
                        updateRow(i, {
                          forma,
                          tipoCartao: forma === 'CARTAO' ? row.tipoCartao ?? 'DEBITO' : undefined,
                        })
                      }
                      className={`forma-pagamento ${row.forma === forma ? 'opcao-escolhida' : ''}`}
                    >
                      {(() => { const Icone = ICONE_DA_FORMA[forma]; return <Icone className="h-5 w-5 shrink-0" />; })()}
                      {PAYMENT_LABELS[forma]}
                    </button>
                  ))}
                </div>

                {row.forma === 'CARTAO' && (
                  <div className="grid grid-cols-2 gap-2">
                    {(['DEBITO', 'CREDITO'] as const).map((tipo) => (
                      <button
                        key={tipo}
                        type="button"
                        onClick={() => updateRow(i, { tipoCartao: tipo })}
                        className={`forma-pagamento ${row.tipoCartao === tipo ? 'opcao-escolhida' : ''}`}
                      >
                        {tipo === 'DEBITO' ? 'Débito' : 'Crédito'}
                      </button>
                    ))}
                  </div>
                )}

                <div className="space-y-1.5">
                <label htmlFor={`${idDoCampo}-${i}`} className="block text-sm font-semibold text-ink-soft">Valor recebido</label>
                <div className="flex gap-2">
                  <CurrencyInput
                    id={`${idDoCampo}-${i}`}
                    className="input flex-1 text-lg font-bold tabular-nums"
                    aria-invalid={!isBalanced && toCents(remaining) < 0}
                    value={row.valor}
                    onChange={(value) => updateRow(i, { valor: value })}
                    placeholder="R$ 0,00"
                  />
                  {!isBalanced && toCents(remaining) > 0 && (
                    <button
                      type="button"
                      onClick={() => fillRemaining(i)}
                      className="shrink-0 min-h-14 px-3 rounded-2xl bg-brand-50 text-brand-600 text-xs font-semibold leading-tight active:scale-95"
                    >
                      Usar
                      <br />
                      restante
                    </button>
                  )}
                </div>
                </div>
              </div>
            ))}

            <div className="space-y-2 rounded-2xl bg-surface-lighter px-3.5 py-3" aria-live="polite">
              <div className="flex items-center justify-between gap-3 text-sm">
                <span className="text-ink-muted">Informado <strong className="font-semibold tabular-nums text-ink">{formatCurrency(informed)}</strong></span>
                {isBalanced ? (
                  <p className="font-semibold text-success">Pagamento completo</p>
                ) : remaining > 0 ? (
                  <p className="font-semibold text-orange-dark tabular-nums">Faltam {formatCurrency(remaining)}</p>
                ) : (
                  <p className="font-semibold text-danger tabular-nums">Excedeu {formatCurrency(Math.abs(remaining))}</p>
                )}
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-line">
                <div
                  className={`h-full transition-all duration-300 ${isBalanced ? 'bg-success' : remaining > 0 ? 'bg-brand-600' : 'bg-danger'}`}
                  style={{ width: `${progress}%` }}
                />
              </div>
            </div>
          </div>}

          {!isCourtesy && !isEmpty && paymentForm.length < 3 && !isBalanced && (
            <button type="button" onClick={addSplit} className="touch-btn-secondary w-full min-h-12 text-sm">
              + Dividir pagamento
            </button>
          )}
        </div>
      ) : step === 'defer-confirm' ? (
        <div className="space-y-5">
          {headerExtra}
          {deferConfirmation ?? <p className="text-sm text-ink-soft">A comanda será encerrada e o saldo ficará pendente.</p>}
        </div>
      ) : (
        <div className="space-y-5">
          {headerExtra}

          <div className="text-center">
            <p className="text-4xl font-extrabold tracking-tight text-ink tabular-nums">{formatCurrency(total)}</p>
            <p className="mt-1 text-sm text-ink-muted">{totalLabel}</p>
          </div>

          {isCourtesy ? (
            <div className="rounded-xl border border-line bg-surface-lighter px-4 py-4 text-center">
              <p className="font-semibold text-success">Cortesia — nenhum pagamento será registrado</p>
            </div>
          ) : (
          <div className="rounded-xl border border-line bg-surface-lighter divide-y divide-line">
            {paymentForm.map((row, i) => {
              const forma = toPaymentForma(row);
              const valor = parseCurrencyInput(row.valor);
              return (
                <div key={i} className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
                  <span className="font-medium text-ink">{PAYMENT_LABELS[forma]}</span>
                  <span className="font-semibold tabular-nums text-ink shrink-0">
                    {formatCurrency(valor)}
                  </span>
                </div>
              );
            })}
          </div>
          )}

          <p className="text-sm text-ink-soft leading-relaxed">{confirmMessage}</p>
        </div>
      )}
    </Modal>
  );
}
