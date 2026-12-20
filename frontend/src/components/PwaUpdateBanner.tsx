import { useEffect, useSyncExternalStore } from 'react';
import { useLocation } from 'react-router-dom';
import { confirmar } from '../lib/confirmar';
import {
  estadoAtualDaTela,
  haAtualizacaoPendente,
  ouvirAtualizacaoPendente,
  podeRecarregarAgora,
  recarregarSeSeguro,
} from '../lib/pwa-reload';

/**
 * TAP-225: aviso discreto quando há versão nova esperando um momento seguro.
 * Cada navegação tenta aplicar a atualização (a tela nova ainda não tem venda
 * aberta); o botão aplica na hora, pedindo confirmação se há algo não salvo.
 */
export function PwaUpdateBanner() {
  const pendente = useSyncExternalStore(ouvirAtualizacaoPendente, haAtualizacaoPendente, () => false);
  const { pathname } = useLocation();

  useEffect(() => {
    if (pendente) recarregarSeSeguro();
  }, [pathname, pendente]);

  if (!pendente) return null;

  const atualizarAgora = async () => {
    if (!podeRecarregarAgora(estadoAtualDaTela())) {
      const ok = await confirmar({
        titulo: 'Atualizar agora?',
        mensagem: 'Há uma venda, cobrança ou edição em andamento nesta tela. Atualizar agora descarta o que não foi salvo.',
        acao: 'Atualizar mesmo assim',
        voltar: 'Terminar antes',
        tipo: 'perigo',
      });
      if (!ok) return;
    }
    window.location.reload();
  };

  return (
    <div
      className="aviso-versao sticky top-0 z-[90] border-b border-brand-700/30 bg-brand-600 px-4 py-1.5 text-on-brand shadow-sm"
      role="status"
      data-testid="pwa-update-banner"
    >
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 text-sm">
        <span>Nova versão disponível</span>
        <button
          type="button"
          onClick={() => void atualizarAgora()}
          data-audit="pwa-update-now"
          className="min-h-11 shrink-0 rounded-xl bg-current/15 px-3 py-1 font-semibold active:bg-current/25"
        >
          Atualizar agora
        </button>
      </div>
    </div>
  );
}
