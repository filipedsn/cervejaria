import { useEffect, useMemo, useState } from 'react';
import { formatCurrency } from '../../lib/api';
import { valorSelecaoPagamento, type ItemPagavel } from '../../lib/operacao';
import {
  PaymentFormModal,
  createDefaultPaymentForm,
  syncCoveringPaymentForm,
  toPaymentForma,
  type PaymentFormRow,
} from '../PaymentFormModal';
import { parseCurrencyInput } from '../../lib/currency';

export interface PagamentoItensInput {
  itens: Array<{ itemId: string; quantidade: number }>;
  pagamentos: Array<{ forma: 'DINHEIRO' | 'PIX' | 'CARTAO_DEBITO' | 'CARTAO_CREDITO'; valor: number }>;
}

/**
 * TAP-232: quem sai antes paga só o que consumiu. O atendente marca os itens
 * (e quantas unidades), recebe e a comanda continua aberta para os demais.
 */
export function PagarItensModal({
  open,
  onClose,
  itens,
  falta,
  erro,
  isPending,
  onConfirm,
}: {
  open: boolean;
  onClose: () => void;
  itens: ItemPagavel[];
  /** O que falta pagar na comanda: o pagamento de itens não pode passar disso. */
  falta: number;
  erro?: string;
  isPending: boolean;
  onConfirm: (input: PagamentoItensInput) => void;
}) {
  const [marcados, setMarcados] = useState<Record<string, number>>({});
  const [paymentForm, setPaymentForm] = useState<PaymentFormRow[]>([]);
  // A lista pode mudar com a janela aberta (outro aparelho, ou pagamento cuja resposta se perdeu):
  // o que já foi pago deixa de contar na escolha.
  const selecao = useMemo(() => Object.fromEntries(itens
    .map((item) => [item.id, Math.min(item.disponivel, marcados[item.id] ?? 0)] as const)
    .filter(([, quantidade]) => quantidade > 0)), [itens, marcados]);
  const total = useMemo(() => valorSelecaoPagamento(selecao, itens), [selecao, itens]);
  const passaDoQueFalta = Math.round(total * 100) > Math.round(falta * 100);

  useEffect(() => {
    if (!open) return;
    setMarcados({});
    setPaymentForm(createDefaultPaymentForm(0));
  }, [open]);

  useEffect(() => {
    setPaymentForm((prev) => syncCoveringPaymentForm(prev, total));
  }, [total]);

  const mudar = (item: ItemPagavel, delta: number) => {
    const proxima = Math.min(item.disponivel, Math.max(0, (selecao[item.id] ?? 0) + delta));
    setMarcados((atual) => ({ ...atual, [item.id]: proxima }));
  };

  const escolhidos = Object.values(selecao).reduce((soma, quantidade) => soma + quantidade, 0);

  const selecaoItens = (
    <div className="space-y-3">
      {erro && <div className="alert-error text-sm">{erro}</div>}
      <p className="text-sm leading-snug text-ink-muted">
        Marque o que a pessoa consumiu. Ela paga só isso e a comanda continua aberta. Falta pagar na comanda: <strong className="text-ink">{formatCurrency(falta)}</strong>.
      </p>
      {itens.length === 0 ? (
        <p className="rounded-xl border border-line bg-surface-lighter p-3 text-sm text-ink-muted">
          Nenhum item para pagar agora. Só entram itens já entregues (ou cobrados ao lançar) que ainda não foram pagos.
        </p>
      ) : (
        <ul className="divide-y divide-line rounded-2xl border border-line bg-surface" aria-label="Itens para pagar">
          {itens.map((item) => {
            const quantidade = selecao[item.id] ?? 0;
            return (
              <li key={item.id} className={`flex items-center gap-3 px-3.5 py-3 ${quantidade > 0 ? 'bg-brand-50' : ''}`}>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold text-ink">{item.nome}</p>
                  <p className="text-[0.8125rem] text-ink-muted">
                    {formatCurrency(item.precoUnit)} · {item.disponivel} a pagar
                    {item.quantidadePaga > 0 ? ` · ${item.quantidadePaga} já pago` : ''}
                  </p>
                </div>
                <div className="flex shrink-0 items-center rounded-xl bg-surface-lighter">
                  <button
                    type="button"
                    className="flex min-h-11 min-w-11 items-center justify-center rounded-lg text-base font-bold text-ink active:bg-line disabled:text-ink-faint"
                    aria-label={`Tirar uma unidade de ${item.nome}`}
                    disabled={quantidade === 0 || isPending}
                    onClick={() => mudar(item, -1)}
                  >
                    −
                  </button>
                  <span className="min-w-6 text-center text-sm font-bold tabular-nums" aria-label={`Unidades de ${item.nome} a pagar`}>{quantidade}</span>
                  <button
                    type="button"
                    className="flex min-h-11 min-w-11 items-center justify-center rounded-lg text-base font-bold text-ink active:bg-line disabled:text-ink-faint"
                    aria-label={`Pagar mais uma unidade de ${item.nome}`}
                    disabled={quantidade >= item.disponivel || isPending}
                    onClick={() => mudar(item, 1)}
                  >
                    +
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {passaDoQueFalta && (
        <p className="alert-error text-sm">
          Esses itens passam do que falta pagar na comanda ({formatCurrency(falta)}). Use Fechar Comanda.
        </p>
      )}
    </div>
  );

  return (
    <PaymentFormModal
      open={open}
      onClose={onClose}
      title={escolhidos > 0 ? `Pagar ${escolhidos} item(ns)` : 'Pagar itens'}
      totalLabel="Itens escolhidos"
      total={passaDoQueFalta || escolhidos === 0 ? 0 : total}
      paymentForm={escolhidos === 0 || passaDoQueFalta ? [] : paymentForm}
      setPaymentForm={setPaymentForm}
      isPending={isPending}
      confirmMessage="Esses itens ficam pagos e a comanda continua aberta para o restante."
      emptyHint={passaDoQueFalta ? 'Esses itens passam do que falta pagar. Use Fechar Comanda.' : 'Marque acima os itens que a pessoa vai pagar.'}
      headerExtra={selecaoItens}
      totalNoTopo={false}
      onConfirm={() => {
        if (escolhidos === 0 || passaDoQueFalta) return;
        onConfirm({
          itens: Object.entries(selecao).map(([itemId, quantidade]) => ({ itemId, quantidade })),
          pagamentos: paymentForm.map((p) => ({ forma: toPaymentForma(p), valor: parseCurrencyInput(p.valor) })),
        });
      }}
    />
  );
}
