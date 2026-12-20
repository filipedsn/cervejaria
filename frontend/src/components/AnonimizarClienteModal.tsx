import { Modal } from './Modal';

interface AnonimizarClienteModalProps {
  open: boolean;
  clienteNome: string;
  pending?: boolean;
  onClose: () => void;
  onConfirm: () => void;
}

/** LGPD (TAP-227): confirmação antes de apagar os dados pessoais do cliente. */
export function AnonimizarClienteModal({
  open,
  clienteNome,
  pending = false,
  onClose,
  onConfirm,
}: AnonimizarClienteModalProps) {
  return (
    <Modal
      open={open}
      onClose={() => !pending && onClose()}
      title="Anonimizar cliente?"
      aviso="perigo"
      footer={
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <button
            type="button"
            className="touch-btn-orange w-full min-h-14"
            disabled={pending}
            onClick={onClose}
          >
            Voltar
          </button>
          <button
            type="button"
            className="touch-btn-danger w-full min-h-14"
            disabled={pending}
            onClick={onConfirm}
          >
            {pending ? 'Anonimizando...' : 'Anonimizar cliente'}
          </button>
        </div>
      }
    >
      <div className="space-y-2 text-ink-soft leading-relaxed">
        <p>
          O nome, o telefone, o e-mail, a data de nascimento, as observações e o consentimento de
          marketing de &ldquo;{clienteNome}&rdquo; serão apagados. O cadastro passa a se chamar
          &ldquo;Cliente anonimizado&rdquo; e sai da lista de clientes.
        </p>
        <p>As vendas continuam no histórico, nos relatórios e no ranking.</p>
        <p className="font-semibold text-ink">Esta ação não pode ser desfeita.</p>
      </div>
    </Modal>
  );
}
