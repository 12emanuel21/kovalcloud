import type { Prisma } from '@prisma/client';
import { RESTAURANT_TIMEZONE } from '../restaurants/business-hours';
import {
  buildReservationReply,
  decideReservation,
  findAvailableTable,
  formatReservationWhen,
  sentence,
  localDateTime,
  parseReservationTime,
  resolveReservationDate,
  resolveReservationMode,
  RESERVATION_DURATION_MINUTES,
} from './reservation-engine';
import { buildDepositLines, depositFor, formatPreOrderLines, type PreOrderItem } from './reservation-preorder';

export const RESERVATIONS_DISABLED_REPLY =
  'Por ahora no tomamos reservas por WhatsApp. Si quieres, te tomo el pedido a domicilio o para recoger, o puedes venir directamente al local.';

const DATE_QUESTION = '¿Para qué día y a qué hora quieres la reserva?';

/** "sábado 29 de noviembre de 2026": la IA lo usa para calcular "mañana" o "el viernes" */
export const todayLabel = (now = new Date(), timeZone = RESTAURANT_TIMEZONE) =>
  now.toLocaleDateString('es-CO', { timeZone, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

export interface BotReservationInput {
  restaurant: {
    id: string;
    reservationMode?: string | null;
    businessHours?: unknown;
    /** % de adelanto si la reserva trae comida pre-ordenada */
    reservationDepositPercent?: number | null;
    paymentDetails?: string | null;
  };
  customerName: string;
  customerPhone: string;
  partySize: number;
  date?: string | null;
  time?: string | null;
  branch?: { id: string; name?: string | null } | null;
  /**
   * Pre-pedido de comida que trae la reserva (para compartir; la cocina no lo prepara antes). Con el
   * producto y su precio del menú queda también en preOrderItems y cuenta para el adelanto.
   */
  preOrder?: Array<{ quantity: number; name: string; menuItemId?: string; unitPrice?: number }>;
  /** true: el cliente aceptó el resumen (se registra); false: solo el resumen con "¿Confirmas?" */
  confirmed: boolean;
  now?: Date;
}

type ReservationDb = Pick<Prisma.TransactionClient, 'restaurantTable' | 'reservation'>;

/**
 * Reserva pedida por WhatsApp, ya con todos los datos. Resuelve fecha y hora en la zona del local,
 * busca la mejor mesa libre (sillas) y decide según el modo:
 * - antes de aceptar: resumen con la mesa sugerida, o la razón por la que no se puede (hora pasada o
 *   fuera del horario en modo AUTO);
 * - al aceptar: crea la reserva CONFIRMED (AUTO con mesa) o PENDING (MANUAL / sin mesa) y avisa al panel.
 */
export async function handleBotReservation(
  db: ReservationDb,
  input: BotReservationInput,
  onCreated?: (reservation: { id: string; status: string }) => void,
): Promise<string> {
  const now = input.now ?? new Date();
  const date = resolveReservationDate(input.date, now);
  const time = parseReservationTime(input.time);
  if (!date || !time) return DATE_QUESTION;
  const reservedAt = localDateTime(date, time.hour, time.minute);
  const partySize = Math.max(1, Math.floor(input.partySize));

  const { table } = await findAvailableTable(db, {
    restaurantId: input.restaurant.id,
    branchId: input.branch?.id ?? null,
    partySize,
    reservedAt,
  });
  const decision = decideReservation({
    mode: resolveReservationMode(input.restaurant.reservationMode),
    reservedAt,
    now,
    businessHours: input.restaurant.businessHours,
    table,
  });
  const details = { partySize, reservedAt, branchName: input.branch?.name, businessHours: input.restaurant.businessHours };
  if (decision.kind === 'PAST' || decision.kind === 'OUTSIDE_HOURS') return buildReservationReply(decision, details);

  // Pre-pedido con precio del menú: subtotal y adelanto (reservationDepositPercent)
  const preOrderItems: PreOrderItem[] = (input.preOrder ?? [])
    .filter((line) => line.menuItemId && typeof line.unitPrice === 'number')
    .map((line) => ({ menuItemId: line.menuItemId!, name: line.name, quantity: line.quantity, unitPrice: Math.round(line.unitPrice!) }));
  const preOrderSubtotal = preOrderItems.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0);
  const depositPercent = input.restaurant.reservationDepositPercent ?? 0;
  const deposit = depositFor(preOrderSubtotal, depositPercent);
  const depositLines = buildDepositLines({
    subtotal: preOrderSubtotal,
    depositAmount: deposit.depositAmount,
    depositPercent,
    paymentDetails: input.restaurant.paymentDetails,
  });

  if (!input.confirmed) {
    const where = input.branch?.name ? ` en la sede ${input.branch.name}` : '';
    const suggested = 'table' in decision ? decision.table : null;
    const lines = [
      sentence(`📅 *Reserva de mesa* para ${partySize} ${partySize === 1 ? 'persona' : 'personas'} el ${formatReservationWhen(reservedAt)}${where}`),
      ...(suggested ? [`Mesa sugerida: ${suggested.number} (${suggested.seats} ${suggested.seats === 1 ? 'silla' : 'sillas'})`] : []),
      ...(preOrderItems.length
        ? ['', '*Pre-pedido:*', ...formatPreOrderLines(preOrderItems).slice(1), ...depositLines.slice(0, 2)]
        : input.preOrder?.length
          ? ['', '*Pre-pedido:*', ...input.preOrder.map((l) => `• ${l.quantity}x ${l.name}`), 'Se paga en el local.']
          : []),
      '',
      '¿Confirmas?',
    ];
    return lines.join('\n');
  }

  // "Sí" repetido: la misma reserva (mismo teléfono y hora) no se duplica
  const existing = await db.reservation.findMany({
    where: {
      restaurantId: input.restaurant.id,
      customerPhone: input.customerPhone,
      reservedAt,
      status: { in: ['PENDING', 'CONFIRMED'] },
    },
    select: { id: true, status: true },
    take: 1,
  });
  if (existing.length > 0) {
    return existing[0].status === 'CONFIRMED'
      ? `✅ Tu reserva para el ${formatReservationWhen(reservedAt)} ya está confirmada. ¡Te esperamos!`
      : `Tu reserva para el ${formatReservationWhen(reservedAt)} ya está registrada y *por confirmar*. El restaurante te escribe por aquí.`;
  }

  const notes = input.preOrder?.length ? `Pre-pedido: ${input.preOrder.map((l) => `${l.quantity}x ${l.name}`).join(', ')}` : null;
  const reservation = await db.reservation.create({
    data: {
      restaurantId: input.restaurant.id,
      branchId: input.branch?.id ?? null,
      tableId: decision.table?.id ?? null,
      customerName: input.customerName,
      customerPhone: input.customerPhone,
      partySize,
      reservedAt,
      durationMinutes: RESERVATION_DURATION_MINUTES,
      status: decision.kind === 'CONFIRMED' ? 'CONFIRMED' : 'PENDING',
      channel: 'WHATSAPP',
      notes,
      ...(preOrderItems.length
        ? {
            preOrderItems: preOrderItems as unknown as Prisma.InputJsonValue,
            preOrderSubtotal,
            depositAmount: deposit.depositAmount,
            depositStatus: deposit.depositStatus,
          }
        : {}),
      ...(decision.kind === 'CONFIRMED' ? { decidedAt: now } : {}),
    },
  });
  onCreated?.(reservation);
  const reply = buildReservationReply(decision, details);
  // Con adelanto: el valor y los medios de pago van con la respuesta
  return deposit.depositAmount > 0 ? [reply, depositLines.slice(1).join('\n')].join('\n\n') : reply;
}
