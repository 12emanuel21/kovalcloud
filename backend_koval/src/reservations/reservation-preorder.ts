import { BadRequestException } from '@nestjs/common';

/**
 * Pre-pedido de una reserva: platos para compartir (toda la mesa) y/o por puesto (Puesto 1: Juan —
 * Perro). Los precios SIEMPRE salen del menú (MenuItem), nunca de lo que envía el cliente. Si el local
 * pide adelanto (reservationDepositPercent) y hay platos, se calcula el abono para dejar la comida lista.
 */

export const DEPOSIT_STATUSES = ['NOT_REQUIRED', 'PENDING', 'PAID'] as const;
export type DepositStatus = (typeof DEPOSIT_STATUSES)[number];

export const PREORDER_MAX_LINES = 60;
export const PREORDER_MAX_QUANTITY = 20;

/** Lo que elige el cliente en el formulario (sin precios) */
export interface PreOrderSelection {
  shared?: Array<{ menuItemId: string; quantity?: number; notes?: string | null }>;
  seats?: Array<{ seatNumber: number; guestName?: string | null; menuItemId: string; quantity?: number; notes?: string | null }>;
}

/** Línea guardada en Reservation.preOrderItems (con el precio del menú al reservar) */
export interface PreOrderItem {
  /** Sin puesto: plato para compartir */
  seatNumber?: number;
  guestName?: string;
  menuItemId: string;
  name: string;
  quantity: number;
  unitPrice: number;
  notes?: string;
}

export interface PreOrderMenuItem {
  id: string;
  name: string;
  price: number;
  isAvailable?: boolean | null;
  deletedAt?: Date | null;
}

const clean = (value: string | null | undefined, max: number) => value?.replace(/\s+/g, ' ').trim().slice(0, max) || undefined;
const money = (value: number) => `$${Math.round(value).toLocaleString('es-CO')}`;

/**
 * Valida la selección contra el menú del local y arma las líneas con precio real.
 * - Productos inexistentes, borrados o no disponibles: error (no se reserva con un plato que no hay).
 * - Puestos: de 1 a `seats` (las sillas de la mesa o, sin mesa, las personas).
 */
export function buildPreOrder(
  selection: PreOrderSelection | null | undefined,
  menuItems: PreOrderMenuItem[],
  options: { seats: number },
): { items: PreOrderItem[]; subtotal: number } {
  const byId = new Map(menuItems.map((item) => [item.id, item]));
  const lines = [
    ...(selection?.shared ?? []).map((line) => ({ ...line, seatNumber: undefined as number | undefined, guestName: undefined as string | null | undefined })),
    ...(selection?.seats ?? []),
  ];
  if (lines.length > PREORDER_MAX_LINES) throw new BadRequestException(`El pre-pedido admite hasta ${PREORDER_MAX_LINES} platos`);

  const items: PreOrderItem[] = [];
  for (const line of lines) {
    const product = byId.get(line.menuItemId);
    if (!product || product.deletedAt || product.isAvailable === false) {
      throw new BadRequestException(`Uno de los platos elegidos ya no está disponible${product ? `: ${product.name}` : ''}`);
    }
    const quantity = Math.floor(Number(line.quantity ?? 1));
    if (!Number.isFinite(quantity) || quantity < 1 || quantity > PREORDER_MAX_QUANTITY) {
      throw new BadRequestException(`La cantidad de ${product.name} debe estar entre 1 y ${PREORDER_MAX_QUANTITY}`);
    }
    const seatNumber = line.seatNumber;
    if (seatNumber !== undefined && (!Number.isInteger(seatNumber) || seatNumber < 1 || seatNumber > options.seats)) {
      throw new BadRequestException(`El puesto ${seatNumber} no existe en esta mesa (1 a ${options.seats})`);
    }
    const guestName = clean(line.guestName, 40);
    const notes = clean(line.notes, 120);
    items.push({
      ...(seatNumber !== undefined ? { seatNumber } : {}),
      ...(guestName && seatNumber !== undefined ? { guestName } : {}),
      menuItemId: product.id,
      name: product.name,
      quantity,
      unitPrice: Math.round(product.price),
      ...(notes ? { notes } : {}),
    });
  }
  const subtotal = items.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0);
  return { items, subtotal };
}

/** Adelanto: solo con platos y porcentaje > 0 (redondeado al peso) */
export function depositFor(subtotal: number, percent: number | null | undefined): { depositAmount: number; depositStatus: DepositStatus } {
  const pct = Math.min(100, Math.max(0, Math.floor(Number(percent) || 0)));
  if (subtotal <= 0 || pct === 0) return { depositAmount: 0, depositStatus: 'NOT_REQUIRED' };
  return { depositAmount: Math.round((subtotal * pct) / 100), depositStatus: 'PENDING' };
}

/** Lee Reservation.preOrderItems (JSON) de forma segura */
export function readPreOrderItems(value: unknown): PreOrderItem[] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (item): item is PreOrderItem =>
      Boolean(item) && typeof item.name === 'string' && typeof item.quantity === 'number' && typeof item.unitPrice === 'number',
  );
}

/** Platos agrupados: primero los de compartir y luego cada puesto ("Puesto 1 · Juan") */
export function groupPreOrder(items: PreOrderItem[]): Array<{ label: string; items: PreOrderItem[] }> {
  const groups: Array<{ label: string; items: PreOrderItem[] }> = [];
  const shared = items.filter((item) => item.seatNumber === undefined);
  if (shared.length) groups.push({ label: 'Para compartir', items: shared });
  const seats = [...new Set(items.map((item) => item.seatNumber).filter((n): n is number => n !== undefined))].sort((a, b) => a - b);
  for (const seat of seats) {
    const seatItems = items.filter((item) => item.seatNumber === seat);
    const guest = seatItems.find((item) => item.guestName)?.guestName;
    groups.push({ label: `Puesto ${seat}${guest ? ` · ${guest}` : ''}`, items: seatItems });
  }
  return groups;
}

/** "🍽️ *Para compartir*\n• 1x Salchipapa familiar — $38.000\n👤 *Puesto 1 · Juan*\n• 1x Perro — $12.000" */
export function formatPreOrderLines(items: PreOrderItem[]): string[] {
  return groupPreOrder(items).flatMap((group) => [
    `${group.label === 'Para compartir' ? '🍽️' : '👤'} *${group.label}*`,
    ...group.items.map((item) => `• ${item.quantity}x ${item.name} — ${money(item.unitPrice * item.quantity)}${item.notes ? ` (${item.notes})` : ''}`),
  ]);
}

/**
 * Subtotal, adelanto y medios de pago del local. Sin adelanto: la comida se paga en el local.
 */
export function buildDepositLines(input: {
  subtotal: number;
  depositAmount: number;
  depositPercent: number;
  paymentDetails?: string | null;
}): string[] {
  if (input.subtotal <= 0) return [];
  const lines = [`Subtotal de la comida: *${money(input.subtotal)}*`];
  if (input.depositAmount <= 0) return [...lines, 'La comida se paga en el local.'];
  const details = input.paymentDetails?.trim();
  return [
    ...lines,
    `💰 Adelanto requerido (${input.depositPercent} %): *${money(input.depositAmount)}* para dejar lista tu comida.`,
    details ? `💳 *Medios de pago:*\n${details}` : 'En un momento te compartimos los datos para el pago.',
    'Envíanos la captura del comprobante por este chat.',
  ];
}
