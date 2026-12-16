/**
 * Aviso en vivo al panel (caja / Inbox) cuando un cliente escribe por WhatsApp. Viaja por WebSocket
 * SOLO a la sala del restaurante (`restaurant_<id>`): ni la cocina ni otro restaurante lo reciben.
 */
export const INCOMING_MESSAGE_EVENT = 'whatsapp:incoming_message';

/** Largo máximo de la vista previa del mensaje */
export const INCOMING_PREVIEW_MAX = 80;

/** Nombres genéricos que pone el canal cuando el contacto no tiene nombre de perfil */
const PLACEHOLDER_NAMES = new Set(['cliente whatsapp', 'cliente baileys']);

export interface IncomingMessageAlert {
  restaurantId: string;
  /** Las conversaciones del Inbox se identifican por el teléfono del cliente */
  conversationId: string;
  phone: string;
  customerName: string | null;
  preview: string;
  timestamp: string;
  /** El bot está pausado en este chat (lo atiende el equipo): nadie más le responderá */
  requiresHumanAttention: boolean;
}

/** "hola   quiero\nuna pizza..." -> una línea de hasta 80 caracteres (con "…" si se cortó) */
export function messagePreview(text: string, max = INCOMING_PREVIEW_MAX): string {
  const line = (text ?? '').replace(/\s+/g, ' ').trim();
  if (line.length <= max) return line;
  return `${line.slice(0, max - 1).trimEnd()}…`;
}

/** Nombre del cliente: el guardado en Clientes; si no, el de su perfil de WhatsApp (si no es genérico) */
export function resolveCustomerName(savedName: string | null | undefined, profileName: string | null | undefined): string | null {
  const saved = savedName?.replace(/\s+/g, ' ').trim();
  if (saved) return saved.slice(0, 60);
  const profile = profileName?.replace(/\s+/g, ' ').trim();
  if (!profile || PLACEHOLDER_NAMES.has(profile.toLowerCase())) return null;
  return profile.slice(0, 60);
}

/** Hora del mensaje según WhatsApp (segundos epoch) o, sin dato válido, la de llegada */
export function messageTimestamp(raw: unknown, now: Date = new Date()): string {
  const seconds = Number(raw);
  if (Number.isFinite(seconds) && seconds > 1_000_000_000) {
    const date = new Date(seconds * 1000);
    // Un reloj del teléfono adelantado no debe dejar el aviso "en el futuro"
    if (date.getTime() <= now.getTime() + 60_000) return date.toISOString();
  }
  return now.toISOString();
}

export function buildIncomingMessageAlert(input: {
  restaurantId: string;
  phone: string;
  text: string;
  savedName?: string | null;
  profileName?: string | null;
  rawTimestamp?: unknown;
  requiresHumanAttention: boolean;
  now?: Date;
}): IncomingMessageAlert {
  return {
    restaurantId: input.restaurantId,
    conversationId: input.phone,
    phone: input.phone,
    customerName: resolveCustomerName(input.savedName, input.profileName),
    preview: messagePreview(input.text),
    timestamp: messageTimestamp(input.rawTimestamp, input.now),
    requiresHumanAttention: input.requiresHumanAttention,
  };
}
