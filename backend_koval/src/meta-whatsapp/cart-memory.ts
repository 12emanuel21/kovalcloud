import type { OrderIntent } from '../ai/ai.service';
import { CHAT_SESSION_TTL_MS } from './chat-session';

type CartItems = OrderIntent['items'];

interface CartSnapshot {
  items: CartItems;
  at: number;
}

/**
 * Último carrito no vacío de cada conversación (restaurante + cliente).
 *
 * La IA rearma `items` en cada turno leyendo el historial, y los mensajes del bot casi nunca nombran
 * los productos. Cuando el cliente solo responde datos ("a nombre de Ronaldo, pago en efectivo"), a
 * veces devuelve el carrito vacío justo al dar el pedido por listo: dice "te dejo el resumen" y el
 * sistema no tiene nada que resumir. Con esta memoria el backend recupera el carrito del turno anterior.
 *
 * En memoria a propósito: dura lo mismo que una sesión de chat (3 h) y un reinicio solo hace que la
 * IA vuelva a preguntar los productos.
 */
export class CartMemory {
  private readonly carts = new Map<string, CartSnapshot>();

  constructor(
    private readonly now: () => number = Date.now,
    private readonly ttlMs = CHAT_SESSION_TTL_MS,
    private readonly maxEntries = 5000,
  ) {}

  private key(restaurantId: string, customerPhone: string): string {
    return `${restaurantId}:${customerPhone}`;
  }

  remember(restaurantId: string, customerPhone: string, items: CartItems): void {
    if (items.length === 0) return;
    if (this.carts.size >= this.maxEntries) this.prune();
    this.carts.set(this.key(restaurantId, customerPhone), { items: items.map((item) => ({ ...item })), at: this.now() });
  }

  /** Carrito guardado si sigue vigente y es posterior a `notBefore` (p. ej. un reinicio de contexto) */
  recall(restaurantId: string, customerPhone: string, notBefore?: Date | null): CartItems | null {
    const key = this.key(restaurantId, customerPhone);
    const snapshot = this.carts.get(key);
    if (!snapshot) return null;
    if (this.now() - snapshot.at > this.ttlMs) {
      this.carts.delete(key);
      return null;
    }
    if (notBefore && snapshot.at <= notBefore.getTime()) return null;
    return snapshot.items.map((item) => ({ ...item }));
  }

  forget(restaurantId: string, customerPhone: string): void {
    this.carts.delete(this.key(restaurantId, customerPhone));
  }

  private prune(): void {
    const cutoff = this.now() - this.ttlMs;
    for (const [key, snapshot] of this.carts) if (snapshot.at < cutoff) this.carts.delete(key);
    // Todo vigente y aún lleno: se descarta el más antiguo (orden de inserción del Map)
    if (this.carts.size >= this.maxEntries) {
      const oldest = this.carts.keys().next().value;
      if (oldest !== undefined) this.carts.delete(oldest);
    }
  }
}

/**
 * Domicilio o recoger dado por listo (o aceptado) con el carrito vacío y sin ser una adición: la IA
 * perdió los productos. Una reserva de mesa no entra (la comida es opcional).
 */
export function lostCartItems(ai: OrderIntent): boolean {
  return (
    ai.intent === 'ORDER' &&
    !ai.addToPreviousOrder &&
    (ai.orderType === 'DELIVERY' || ai.orderType === 'TAKEAWAY') &&
    (ai.readyToConfirm || ai.customerConfirmed) &&
    ai.items.length === 0
  );
}

/** Respuesta cuando el pedido está listo pero no hay productos (ni recuperados): se preguntan, sin "resumen" */
export const MISSING_ITEMS_REPLY = 'Antes de enviarte el resumen, ¿me confirmas qué productos quieres pedir? 😊';
