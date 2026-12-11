import type { OrderIntent } from '../ai/ai.service';
import { CHAT_SESSION_TTL_MS } from './chat-session';
import type { OrderLine } from './order-flow';
import { normalizeQuickText } from './quick-replies';

/** Lo que el cliente ya dio en la conversación: productos y datos del pedido */
export interface OrderDraft {
  items: OrderIntent['items'];
  customerName?: string;
  deliveryAddress?: string;
  neighborhood?: string;
  branch?: string;
  paymentMethod?: OrderIntent['paymentMethod'];
  orderType?: OrderIntent['orderType'];
}

const TEXT_FIELDS = ['customerName', 'deliveryAddress', 'neighborhood', 'branch'] as const;

interface Snapshot {
  draft: OrderDraft;
  at: number;
}

const emptyDraft = (): OrderDraft => ({ items: [] });

/** Huella del carrito ("a:1|b:2"), sin importar el orden ni las notas */
const cartSignature = (items: OrderIntent['items']): string =>
  items
    .map((item) => `${item.productId}:${item.quantity}`)
    .sort()
    .join('|');

const hasContent = (draft: OrderDraft): boolean =>
  draft.items.length > 0 || Boolean(draft.paymentMethod) || Boolean(draft.orderType) || TEXT_FIELDS.some((field) => draft[field]);

/**
 * Borrador del pedido de cada conversación (restaurante + cliente).
 *
 * La IA rearma el pedido en cada turno leyendo el historial, y los mensajes del bot casi nunca repiten
 * los productos ni los datos. Al dar el pedido por listo a veces "olvida" algo que el cliente ya dijo:
 * el carrito (items vacío) o el nombre y la dirección. Entonces dice "te dejo el resumen" y el sistema
 * no puede armarlo. Este borrador junta lo último que la IA extrajo de cada dato y el backend completa
 * con él lo que falte.
 *
 * Solo completa campos vacíos: un dato nuevo del cliente siempre reemplaza al anterior. En memoria a
 * propósito: dura lo mismo que una sesión de chat (3 h) y un reinicio solo hace que el bot vuelva a
 * preguntar lo que falte.
 */
export class OrderDraftMemory {
  private readonly drafts = new Map<string, Snapshot>();
  /** Carrito del último pedido registrado de cada chat: la IA lo sigue viendo en el historial y lo repite */
  private readonly registered = new Map<string, { signature: string; at: number }>();
  /** Último resumen con "¿Confirmas?" enviado a cada chat: el texto exacto y el pedido que muestra */
  private readonly summaries = new Map<string, { message: string; ai: OrderIntent; at: number }>();

  constructor(
    private readonly now: () => number = Date.now,
    private readonly ttlMs = CHAT_SESSION_TTL_MS,
    private readonly maxEntries = 5000,
  ) {}

  private key(restaurantId: string, customerPhone: string): string {
    return `${restaurantId}:${customerPhone}`;
  }

  /**
   * Suma al borrador lo que trae este turno de la IA y devuelve el borrador resultante. Un borrador
   * vencido o anterior a `notBefore` (reinicio de contexto) se descarta. Las adiciones a un pedido ya
   * registrado no cambian el carrito.
   */
  merge(restaurantId: string, customerPhone: string, ai: OrderIntent, notBefore?: Date | null): OrderDraft {
    const key = this.key(restaurantId, customerPhone);
    const current = this.drafts.get(key);
    const stale = !current || this.now() - current.at > this.ttlMs || (notBefore != null && current.at <= notBefore.getTime());
    const draft: OrderDraft = stale ? emptyDraft() : { ...current.draft, items: current.draft.items.map((item) => ({ ...item })) };

    // El carrito del pedido ya registrado no vale como borrador de uno nuevo (la IA lo copia del historial)
    const registered = this.registered.get(key);
    const repeatsRegistered =
      registered !== undefined && this.now() - registered.at <= this.ttlMs && registered.signature === cartSignature(ai.items);
    if (!ai.addToPreviousOrder && ai.items.length > 0 && !repeatsRegistered) draft.items = ai.items.map((item) => ({ ...item }));
    for (const field of TEXT_FIELDS) {
      const value = ai[field]?.trim();
      if (value) draft[field] = value;
    }
    if (ai.paymentMethod) draft.paymentMethod = ai.paymentMethod;
    if (ai.orderType) draft.orderType = ai.orderType;

    if (!hasContent(draft)) {
      this.drafts.delete(key);
      return draft;
    }
    if (!this.drafts.has(key) && this.drafts.size >= this.maxEntries) this.prune();
    this.drafts.delete(key); // reinsertar deja el Map en orden de última actividad
    this.drafts.set(key, { draft, at: this.now() });
    return { ...draft, items: draft.items.map((item) => ({ ...item })) };
  }

  /**
   * Respuesta enviada en este turno. Con `summary` (resumen de pedido o de adición) queda pendiente de
   * confirmar; sin él, cualquier resumen anterior deja de estar pendiente.
   */
  setPendingSummary(restaurantId: string, customerPhone: string, summary: OrderIntent | null, message: string): void {
    const key = this.key(restaurantId, customerPhone);
    this.summaries.delete(key);
    if (!summary) return;
    if (this.summaries.size >= this.maxEntries) {
      const oldest = this.summaries.keys().next().value;
      if (oldest !== undefined) this.summaries.delete(oldest);
    }
    this.summaries.set(key, { message: message.trim(), ai: { ...summary, items: summary.items.map((item) => ({ ...item })) }, at: this.now() });
  }

  /** Pedido del resumen pendiente, solo si el último mensaje del bot es ese mismo resumen */
  pendingSummary(restaurantId: string, customerPhone: string, lastBotMessage: string | null | undefined): OrderIntent | null {
    const pending = this.summaries.get(this.key(restaurantId, customerPhone));
    if (!pending || this.now() - pending.at > this.ttlMs) return null;
    if ((lastBotMessage ?? '').trim() !== pending.message) return null;
    return { ...pending.ai, items: pending.ai.items.map((item) => ({ ...item })) };
  }

  /** Pedido registrado: se descarta el borrador y se recuerda su carrito para no revivirlo */
  forget(restaurantId: string, customerPhone: string, registeredItems: OrderIntent['items'] = []): void {
    const key = this.key(restaurantId, customerPhone);
    this.drafts.delete(key);
    this.summaries.delete(key);
    if (registeredItems.length === 0) return;
    if (!this.registered.has(key) && this.registered.size >= this.maxEntries) {
      const oldest = this.registered.keys().next().value;
      if (oldest !== undefined) this.registered.delete(oldest);
    }
    this.registered.delete(key);
    this.registered.set(key, { signature: cartSignature(registeredItems), at: this.now() });
  }

  private prune(): void {
    const cutoff = this.now() - this.ttlMs;
    for (const [key, snapshot] of this.drafts) if (snapshot.at < cutoff) this.drafts.delete(key);
    // Todo vigente y aún lleno: se descarta el de actividad más antigua
    if (this.drafts.size >= this.maxEntries) {
      const oldest = this.drafts.keys().next().value;
      if (oldest !== undefined) this.drafts.delete(oldest);
    }
  }
}

/**
 * Domicilio o recoger dado por listo (o aceptado), sin ser una adición: el pedido debe estar completo.
 * El tipo puede venir del borrador: al aceptar ("sí, perfecto") la IA a veces lo omite.
 */
export function isOrderClosing(ai: OrderIntent, draft?: OrderDraft): boolean {
  const orderType = ai.orderType ?? draft?.orderType;
  return (
    ai.intent === 'ORDER' &&
    !ai.addToPreviousOrder &&
    (orderType === 'DELIVERY' || orderType === 'TAKEAWAY') &&
    (ai.readyToConfirm || ai.customerConfirmed)
  );
}

/** Completa con el borrador los productos y datos que la IA dejó vacíos. Devuelve qué recuperó */
export function fillFromDraft(ai: OrderIntent, draft: OrderDraft): { ai: OrderIntent; restored: string[] } {
  const filled: OrderIntent = { ...ai };
  const restored: string[] = [];
  if (ai.items.length === 0 && draft.items.length > 0) {
    filled.items = draft.items.map((item) => ({ ...item }));
    restored.push('items');
  }
  for (const field of TEXT_FIELDS) {
    if (!ai[field]?.trim() && draft[field]) {
      filled[field] = draft[field];
      restored.push(field);
    }
  }
  if (!ai.paymentMethod && draft.paymentMethod) {
    filled.paymentMethod = draft.paymentMethod;
    restored.push('paymentMethod');
  }
  if (!ai.orderType && draft.orderType) {
    filled.orderType = draft.orderType;
    restored.push('orderType');
  }
  return { ai: filled, restored };
}

export const MISSING_ORDER_TYPE_REPLY = 'Antes de enviarte el resumen, ¿lo quieres a domicilio o para recoger? 😊';
export const MISSING_ITEMS_REPLY = 'Antes de enviarte el resumen, ¿me confirmas qué productos quieres pedir? 😊';
export const MISSING_ADDRESS_REPLY = 'Antes de enviarte el resumen, ¿me confirmas la dirección de entrega con el barrio? 📍';

/**
 * Pedido listo o aceptado pero incompleto (ni con el borrador): se pregunta lo que falta, nunca un
 * "te dejo el resumen" o un "pedido registrado" sin pedido. Orden: tipo, productos, dirección.
 */
export function missingOrderDataReply(ai: OrderIntent, lines: OrderLine[]): string {
  if (ai.orderType !== 'DELIVERY' && ai.orderType !== 'TAKEAWAY') return MISSING_ORDER_TYPE_REPLY;
  return lines.length === 0 ? MISSING_ITEMS_REPLY : MISSING_ADDRESS_REPLY;
}

/** Palabras de un "sí" a secas ("si perfecto", "dale, confirmo", "listo 👍") */
const AFFIRMATIVE_WORDS = new Set([
  'si', 'sii', 'siii', 'sip', 'ok', 'okay', 'oki', 'vale', 'dale', 'listo', 'perfecto', 'perfecta', 'claro', 'correcto',
  'confirmo', 'confirmado', 'confirmada', 'confirmar', 'exacto', 'eso', 'asi', 'esta', 'bien', 'de', 'una', 'va', 'hagale',
  'hagamosle', 'ese', 'por', 'favor', 'porfa', 'porfavor', 'gracias', 'super', 'genial', 'todo', 'ya', 'es', 'mi', 'pedido',
]);
/** Palabras que convierten el "sí" en otra cosa ("sí, pero sin cebolla", "sí, agrégale...") */
const AFFIRMATIVE_REQUIRED = new Set(['si', 'sii', 'siii', 'sip', 'ok', 'okay', 'oki', 'vale', 'dale', 'listo', 'perfecto', 'perfecta', 'claro', 'correcto', 'confirmo', 'confirmado', 'confirmada', 'confirmar', 'exacto', 'hagale', 'hagamosle']);

/**
 * El mensaje es solo una aceptación ("sí perfecto", "dale", "confirmo 👍"), sin cambios ni preguntas.
 * Con un resumen pendiente ("¿Confirmas?") vale como confirmación aunque la IA no la marque.
 */
export function isPlainAffirmative(text: string | null | undefined): boolean {
  if (!text || /[?¿]/.test(text)) return false;
  const words = normalizeQuickText(text).split(/\s+/).filter(Boolean);
  if (words.length === 0 || words.length > 8) return false;
  return words.every((word) => AFFIRMATIVE_WORDS.has(word)) && words.some((word) => AFFIRMATIVE_REQUIRED.has(word));
}

/**
 * La respuesta de la IA no sirve con el pedido incompleto: no pregunta nada ("Te dejo el resumen 🙌")
 * o dice que ya quedó registrado. Si pregunta algo (p. ej. responde "¿cuál me recomiendas?"), se respeta.
 */
export function needsMissingDataReply(ai: OrderIntent): boolean {
  return ai.customerConfirmed || !/\?/.test(ai.responseToUser ?? '') || claimsRegistered(ai.responseToUser);
}

/** La IA afirma que el pedido ya quedó registrado o confirmado (solo el sistema puede decirlo) */
export function claimsRegistered(text: string | null | undefined): boolean {
  return /\b(registrad[oa]s?|confirmad[oa]s?)\b/i.test(text ?? '');
}

/**
 * El cliente aceptó un resumen: se registra exactamente lo que ese resumen mostró (productos, tipo,
 * datos y si era una adición), con la respuesta de la IA de este turno.
 */
export function applyConfirmedSummary(ai: OrderIntent, summary: OrderIntent): OrderIntent {
  const defined = <T>(value: T | undefined, fallback: T | undefined) => (value === undefined ? fallback : value);
  return {
    ...ai,
    intent: 'ORDER',
    items: summary.items.map((item) => ({ ...item })),
    addToPreviousOrder: summary.addToPreviousOrder,
    orderType: defined(summary.orderType, ai.orderType),
    customerName: defined(summary.customerName, ai.customerName),
    deliveryAddress: defined(summary.deliveryAddress, ai.deliveryAddress),
    neighborhood: defined(summary.neighborhood, ai.neighborhood),
    branch: defined(summary.branch, ai.branch),
    paymentMethod: defined(summary.paymentMethod, ai.paymentMethod),
    readyToConfirm: true,
    customerConfirmed: true,
  };
}

/** Último mensaje del bot en el historial (null si no hay) */
export function lastBotMessage(history: Array<{ role: string; message: string }>): string | null {
  for (let i = history.length - 1; i >= 0; i--) if (history[i].role === 'model') return history[i].message;
  return null;
}
