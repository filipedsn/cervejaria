import { useEffect, useId, useRef, useSyncExternalStore } from 'react';
import { ouvirPergunta, perguntaAberta } from '../lib/confirmar';
import { segurarToques } from '../lib/segurar-toques';
import { IconeAviso } from './IconeAviso';

/**
 * Janela de `confirmar()` e `avisar()`. Usa <dialog> nativo porque o editor de acessos também usa:
 * só assim ela fica por cima dele.
 */
export function JanelaConfirmacao() {
  const aberta = useSyncExternalStore(ouvirPergunta, perguntaAberta, () => null);
  const ref = useRef<HTMLDialogElement>(null);
  const tituloId = useId();
  const mensagemId = useId();

  useEffect(() => {
    if (!aberta) return;
    const foco = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const dialog = ref.current;
    dialog?.showModal();
    const liberar = segurarToques(dialog);
    // O primeiro foco fica no último botão: desistir, quando há essa opção.
    dialog?.querySelector<HTMLButtonElement>('button:last-of-type')?.focus();
    return () => {
      liberar();
      dialog?.close();
      foco?.focus({ preventScroll: true });
    };
  }, [aberta]);

  if (!aberta) return null;
  const { pergunta, responder } = aberta;

  return (
    <dialog
      ref={ref}
      role="alertdialog"
      aria-modal="true"
      aria-labelledby={tituloId}
      aria-describedby={pergunta.mensagem ? mensagemId : undefined}
      onCancel={(event) => { event.preventDefault(); event.stopPropagation(); responder(false); }}
      // A janela de baixo também escuta Esc e Tab.
      onKeyDown={(event) => event.stopPropagation()}
      className="janela janela-aviso m-auto w-[calc(100%-2.5rem)] max-w-sm rounded-2xl border border-line bg-surface p-5 text-center text-ink shadow-xl backdrop:bg-[var(--cor-fundo-janela,rgb(0_0_0/0.5))]"
    >
      <IconeAviso tipo={pergunta.tipo} />
      <h2 id={tituloId} className="text-xl font-bold leading-tight">{pergunta.titulo}</h2>
      {pergunta.mensagem && <p id={mensagemId} className="mt-2 text-base leading-relaxed text-ink-soft">{pergunta.mensagem}</p>}
      <div className="mt-5 flex flex-col gap-2">
        <button
          type="button"
          className={`${pergunta.tipo === 'perigo' ? 'touch-btn-danger' : 'touch-btn-primary'} w-full`}
          onClick={() => responder(true)}
        >
          {pergunta.acao}
        </button>
        {pergunta.voltar && (
          <button type="button" className="touch-btn-orange w-full" onClick={() => responder(false)}>
            {pergunta.voltar}
          </button>
        )}
      </div>
    </dialog>
  );
}
