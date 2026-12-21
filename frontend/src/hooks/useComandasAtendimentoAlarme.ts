import { useEffect, useRef } from 'react';
import {
  ensurePedidoAlertAudioRunning,
  isPedidoAlertAudioLocked,
  manterAudioLiberado,
  playAlertaAgora,
} from '../lib/pedido-alert';

const INTERVALO_PADRAO_SEGUNDOS = 10;

export function normalizarIntervaloAlarmeComandas(segundos: number): number {
  if (!Number.isFinite(segundos)) return INTERVALO_PADRAO_SEGUNDOS;
  return Math.min(120, Math.max(5, Math.round(segundos)));
}

/**
 * Enquanto a tela de comandas estiver aberta e houver pendência de Servir ou
 * solicitação de pagamento, repete o alerta no intervalo configurado.
 * `chegadas` sobe a cada pedido novo: toca na hora, mesmo com o alarme já repetindo por outro.
 */
export function useComandasAtendimentoAlarme(params: {
  ativo: boolean;
  intervaloSegundos: number;
  precisaAlarme: boolean;
  chegadas?: number;
}) {
  const { ativo, intervaloSegundos, precisaAlarme, chegadas = 0 } = params;
  const tocouImediatamente = useRef(false);
  const chegadasAvisadas = useRef(chegadas);

  // Desde que a tela abre, e não só com pendência: o toque que libera o som costuma vir antes do pedido.
  useEffect(() => (ativo ? manterAudioLiberado() : undefined), [ativo]);

  useEffect(() => {
    if (!ativo || !precisaAlarme) {
      tocouImediatamente.current = false;
      return;
    }

    const ms = normalizarIntervaloAlarmeComandas(intervaloSegundos) * 1000;

    let cancelled = false;
    let timer: ReturnType<typeof setInterval> | null = null;

    // Com o som travado, um aviso só fica à espera do toque; sem isso eles se somam e tocam juntos.
    let esperandoToque = false;
    const tocar = () => {
      if (isPedidoAlertAudioLocked()) {
        if (esperandoToque) return;
        esperandoToque = true;
      }
      void ensurePedidoAlertAudioRunning().then((ok) => {
        esperandoToque = false;
        if (!ok || cancelled) return;
        void playAlertaAgora();
      });
    };

    if (!tocouImediatamente.current || chegadasAvisadas.current !== chegadas) {
      tocouImediatamente.current = true;
      chegadasAvisadas.current = chegadas;
      tocar();
    }

    timer = setInterval(tocar, ms);

    return () => {
      cancelled = true;
      if (timer) clearInterval(timer);
    };
  }, [ativo, intervaloSegundos, precisaAlarme, chegadas]);
}
