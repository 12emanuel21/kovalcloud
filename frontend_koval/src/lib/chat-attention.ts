/**
 * Chats que requieren a una persona: la IA se pausó sola (cliente insistente/agresivo o reclamo).
 * El backend emite "chat_attention_required" por WebSocket; el notificador del panel lo avisa y el
 * Inbox se actualiza con estos eventos del navegador.
 */
export const ATTENTION_BADGE = '⚠️ Atención requerida — IA pausada';

/** Llegó una alerta: el Inbox recarga la bandeja */
export const CHAT_ATTENTION_EVENT = 'koval:chat-attention';
/** "Abrir chat" desde el aviso estando ya en el Inbox (detail = teléfono) */
export const OPEN_CHAT_EVENT = 'koval:open-chat';

/** Marcador "system" de la alerta en el historial: "[SYSTEM_ATTENTION_REQUIRED] <motivo>" */
export const ATTENTION_MARKER = '[SYSTEM_ATTENTION_REQUIRED]';

export interface ChatAttentionAlert {
  restaurantId: string;
  customerPhone: string;
  reason: string;
  at: string;
}

/** URL del socket (igual que el tablero de pedidos): directo al backend en :3030, si no vía Nginx */
export function socketUrl(): string {
  if (typeof window === 'undefined') return '/';
  return window.location.port === '3030' ? `${window.location.protocol}//${window.location.hostname}:4000` : '/';
}
