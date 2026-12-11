import { useEffect } from 'react';
import { registrarTrabalhoEmAndamento } from '../lib/pwa-reload';

/**
 * TAP-225: enquanto `ativo` for verdadeiro (carrinho com itens, pagamento em
 * edição), uma versão nova do app não recarrega a página sozinha.
 */
export function useTrabalhoEmAndamento(ativo: boolean): void {
  useEffect(() => {
    if (!ativo) return;
    return registrarTrabalhoEmAndamento();
  }, [ativo]);
}
