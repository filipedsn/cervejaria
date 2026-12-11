import { useCallback, useEffect, useState } from 'react';
import {
  ensurePedidoAlertAudioRunning,
  isPedidoAlertAudioLocked,
  isPedidoAlertEnabled,
  playPedidoAlertPreview,
  setPedidoAlertEnabled,
  stopPedidoAlertRepeat,
  unlockPedidoAlertAudio,
} from '../lib/pedido-alert';
import {
  isPushSupported,
  subscribePedidoPush,
  unsubscribePedidoPush,
} from '../lib/push-notifications';

export type PedidoPushStatus = 'granted' | 'denied' | 'unsupported' | 'disabled' | 'unknown';

/**
 * Preferência de alerta de pedidos do aparelho: som, vibração e push.
 *
 * TAP-219: a fila de pedidos do evento aberto (modelo por evento) saiu daqui;
 * os alertas das telas do PDV ficam nos hooks da comanda, da cozinha e do balcão.
 */
export function usePedidoAlertSound() {
  const [alertEnabled, setAlertEnabledState] = useState(() => isPedidoAlertEnabled());
  const [audioLocked, setAudioLocked] = useState(() => isPedidoAlertAudioLocked());
  const [pushStatus, setPushStatus] = useState<PedidoPushStatus>('unknown');

  const syncAudioLockState = useCallback(() => {
    setAudioLocked(isPedidoAlertAudioLocked());
  }, []);

  const tryRestoreAlerts = useCallback(async () => {
    if (!isPedidoAlertEnabled()) return;
    syncAudioLockState();
    if (!isPedidoAlertAudioLocked()) return;
    const ok = await unlockPedidoAlertAudio();
    setAudioLocked(!ok);
  }, [syncAudioLockState]);

  const syncPushSubscription = useCallback(async () => {
    if (!alertEnabled) {
      setPushStatus('unknown');
      return;
    }
    if (!isPushSupported()) {
      setPushStatus('unsupported');
      return;
    }
    const result = await subscribePedidoPush();
    setPushStatus(result);
  }, [alertEnabled]);

  useEffect(() => {
    if (!alertEnabled) return;
    void syncPushSubscription();
  }, [alertEnabled, syncPushSubscription]);

  useEffect(() => {
    if (!alertEnabled) return;

    syncAudioLockState();

    const onResume = () => {
      if (document.visibilityState === 'visible') void tryRestoreAlerts();
    };

    const onInteract = () => {
      void tryRestoreAlerts();
    };

    document.addEventListener('visibilitychange', onResume);
    window.addEventListener('focus', onResume);
    window.addEventListener('pageshow', onResume);
    document.addEventListener('pointerdown', onInteract, { passive: true });

    return () => {
      document.removeEventListener('visibilitychange', onResume);
      window.removeEventListener('focus', onResume);
      window.removeEventListener('pageshow', onResume);
      document.removeEventListener('pointerdown', onInteract);
    };
  }, [alertEnabled, syncAudioLockState, tryRestoreAlerts]);

  const togglePedidoAlert = useCallback(async () => {
    if (!alertEnabled || audioLocked) {
      if (!alertEnabled) {
        setPedidoAlertEnabled(true);
        setAlertEnabledState(true);
      }
      const ok = await ensurePedidoAlertAudioRunning();
      setAudioLocked(!ok);
      if (ok) await playPedidoAlertPreview();
      const pushResult = await subscribePedidoPush();
      setPushStatus(pushResult);
      return;
    }

    setPedidoAlertEnabled(false);
    setAlertEnabledState(false);
    stopPedidoAlertRepeat();
    await unsubscribePedidoPush();
    setPushStatus('unknown');
  }, [alertEnabled, audioLocked]);

  return {
    alertEnabled,
    alertNeedsUnlock: alertEnabled && audioLocked,
    pushStatus,
    togglePedidoAlert,
  };
}
