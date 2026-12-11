import type { OrderIntent } from '../ai/ai.service';
import { CHAT_SESSION_TTL_MS } from './chat-session';
import type { OrderLine } from './order-flow';

/** Lo que el cliente ya dio en la conversación: productos y datos del pedido */
export interface OrderDraft {
  items: OrderIntent['items'];
  customerName?: string;
  deliveryAddress?: string;
  neighborhood?: string;
  branch?: string;
  paymentMethod?: OrderIntent['paymentMethod'];
}

const TEXT_FIELDS = ['customerName', 'deliveryAddress', 'neighborhood', 'branch'] as const;

interface Snapshot {
  draft: OrderDraft;
  at: number;
}

const emptyDraft = (): OrderDraft => ({ items: [] });

const hasContent = (draft: OrderDraft): boolean =>
  draft.items.length > 0 || Boolean(draft.paymentMethod) || TEXT_FIELDS.some((field) => draft[field]);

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

    if (!ai.addToPreviousOrder && ai.items.length > 0) draft.items = ai.items.map((item) => ({ ...item }));
    for (const field of TEXT_FIELDS) {
      const value = ai[field]?.trim();
      if (value) draft[field] = value;
    }
    if (ai.paymentMethod) draft.paymentMethod = ai.paymentMethod;

    if (!hasContent(draft)) {
      this.drafts.delete(key);
      return draft;
    }
    if (!this.drafts.has(key) && this.drafts.size >= this.maxEntries) this.prune();
    this.drafts.delete(key); // reinsertar deja el Map en orden de última actividad
    this.drafts.set(key, { draft, at: this.now() });
    return { ...draft, items: draft.items.map((item) => ({ ...item })) };
  }

  forget(restaurantId: string, customerPhone: string): void {
    this.drafts.delete(this.key(restaurantId, customerPhone));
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

/** Domicilio o recoger dado por listo (o aceptado), sin ser una adición: el pedido debe estar completo */
export function isOrderClosing(ai: OrderIntent): boolean {
  return (
    ai.intent === 'ORDER' &&
    !ai.addToPreviousOrder &&
    (ai.orderType === 'DELIVERY' || ai.orderType === 'TAKEAWAY') &&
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
  return { ai: filled, restored };
}

export const MISSING_ITEMS_REPLY = 'Antes de enviarte el resumen, ¿me confirmas qué productos quieres pedir? 😊';
export const MISSING_ADDRESS_REPLY = 'Antes de enviarte el resumen, ¿me confirmas la dirección de entrega con el barrio? 📍';

/**
 * Pedido listo pero incompleto (ni con el borrador): se pregunta lo que falta, nunca un "te dejo el
 * resumen" sin resumen. Sin productos, los productos; si no, en domicilio falta la dirección.
 */
export function missingOrderDataReply(lines: OrderLine[]): string {
  return lines.length === 0 ? MISSING_ITEMS_REPLY : MISSING_ADDRESS_REPLY;
}
