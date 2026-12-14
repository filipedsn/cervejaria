import { useEffect, useState } from 'react';
import { getSocket } from '../lib/socket';

interface ConnectionStatusProps {
  /** Admin e telas sem tempo real não precisam monitorar o socket */
  trackSocket?: boolean;
}

export function ConnectionStatus({ trackSocket = true }: ConnectionStatusProps) {
  const [online, setOnline] = useState(navigator.onLine);
  const [socketConnected, setSocketConnected] = useState(!trackSocket);

  useEffect(() => {
    const handleOnline = () => setOnline(true);
    const handleOffline = () => setOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    if (!trackSocket) {
      return () => {
        window.removeEventListener('online', handleOnline);
        window.removeEventListener('offline', handleOffline);
      };
    }

    const socket = getSocket();
    const onConnect = () => setSocketConnected(true);
    const onDisconnect = () => setSocketConnected(false);
    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    setSocketConnected(socket.connected);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
    };
  }, [trackSocket]);

  if (online && socketConnected) return null;

  return (
    <div
      // Abaixo do cabeçalho, sem cobrir os botões dele nem receber toque.
      className={`aviso-conexao pointer-events-none fixed inset-x-4 top-[calc(env(safe-area-inset-top)+4.25rem)] z-50 mx-auto w-fit rounded-full px-4 py-2 text-center text-sm font-semibold text-surface shadow-lg ${
        !online ? 'bg-danger' : 'bg-orange'
      }`}
    >
      {!online ? 'Sem conexão — verifique a internet' : 'Reconectando...'}
    </div>
  );
}
