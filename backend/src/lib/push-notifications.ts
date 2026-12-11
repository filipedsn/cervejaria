/**
 * Chave pública VAPID para o navegador assinar notificações push.
 * TAP-220: o único envio (pedido do portal por evento) saiu com o modelo antigo.
 */
export function getVapidPublicKey(): string | null {
  return process.env.VAPID_PUBLIC_KEY?.trim() ?? null;
}
