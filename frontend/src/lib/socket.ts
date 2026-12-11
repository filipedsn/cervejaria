import { io, Socket } from 'socket.io-client';
import { criarDetectorDeReconexao } from './socket-resync';

let socket: Socket | null = null;
const joinedEventoIds = new Set<string>();
let joinedCervejariaId: string | null = null;
let onServerDisconnect: (() => void) | null = null;
let onReconnect: (() => void) | null = null;
const detectorDeReconexao = criarDetectorDeReconexao();

/** Socket.IO does not reconnect after a server-side disconnect, so the session must be revalidated. */
export function setServerDisconnectHandler(handler: (() => void) | null): void {
  onServerDisconnect = handler;
}

/** TAP-226: chamado a cada reconexão (não na 1ª conexão) para refazer as consultas da operação. */
export function setReconnectHandler(handler: (() => void) | null): void {
  onReconnect = handler;
}

function rejoinRooms(s: Socket): void {
  if (joinedCervejariaId) {
    s.emit('join:cervejaria', joinedCervejariaId);
  }
  for (const eventoId of joinedEventoIds) {
    s.emit('join:evento', eventoId);
  }
}

export function getSocket(): Socket {
  if (!socket) {
    socket = io(import.meta.env.VITE_SOCKET_URL ?? '', {
      autoConnect: false,
      transports: ['websocket', 'polling'],
      withCredentials: true,
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 5000,
    });
    socket.on('connect', () => {
      rejoinRooms(socket!);
      const reconexao = detectorDeReconexao.aoConectar();
      // Se um dia o servidor ligar connection state recovery, os eventos perdidos já chegam sozinhos.
      if (reconexao && !socket!.recovered) onReconnect?.();
    });
    socket.on('disconnect', (reason) => {
      if (reason === 'io server disconnect') onServerDisconnect?.();
    });
  }
  return socket;
}

/**
 * `connect()` de novo enquanto a 1ª conexão espera o aceite do servidor manda um
 * 2º pacote CONNECT, o servidor derruba o socket e ele reconecta ~1 s depois
 * (acontecia em todo login). Com o socket já ativo (conectando ou reconectando
 * sozinho), basta esperar: o 'connect' entra nas salas.
 */
function ensureConnecting(s: Socket): void {
  if (!s.active) s.connect();
}

export function connectSocket(cervejariaId: string): Socket {
  const s = getSocket();
  joinedCervejariaId = cervejariaId;
  if (s.connected) rejoinRooms(s);
  else ensureConnecting(s);
  return s;
}

/** Portal público do cliente — cookie cliente_token autentica no socket. */
export function connectClientePortalSocket(): Socket {
  const s = getSocket();
  if (!s.connected) ensureConnecting(s);
  return s;
}

export function joinEvento(eventoId: string): void {
  joinedEventoIds.add(eventoId);
  const s = getSocket();
  if (s.connected) s.emit('join:evento', eventoId);
}

export function leaveEvento(eventoId: string): void {
  joinedEventoIds.delete(eventoId);
  getSocket().emit('leave:evento', eventoId);
}

export function disconnectSocket(): void {
  joinedEventoIds.clear();
  joinedCervejariaId = null;
  detectorDeReconexao.reiniciar();
  // Também encerra um socket que ainda estava conectando (logout no meio do login).
  if (socket?.active || socket?.connected) socket.disconnect();
}
