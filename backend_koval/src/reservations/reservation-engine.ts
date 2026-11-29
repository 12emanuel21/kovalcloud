import type { Prisma } from '@prisma/client';
import { RESTAURANT_TIMEZONE, isWithinBusinessHours, readBusinessHours, formatScheduleLines } from '../restaurants/business-hours';
import { timeZoneOffsetMinutes } from '../orders/daily-number';

/**
 * Reservas de mesa: fecha/hora en la zona del local, mejor mesa por sillas, disponibilidad por franja y
 * decisión según el modo del local (MANUAL: por confirmar; AUTO: confirma sola dentro del horario si
 * hay mesa libre). Funciones puras + consultas mínimas: las usan el bot y el panel.
 */
export const RESERVATION_MODES = ['MANUAL', 'AUTO'] as const;
export type ReservationMode = (typeof RESERVATION_MODES)[number];
export const RESERVATION_STATUSES = ['PENDING', 'CONFIRMED', 'REJECTED', 'CANCELLED'] as const;
export type ReservationStatus = (typeof RESERVATION_STATUSES)[number];

/** Cuánto ocupa una reserva su mesa (para no darla dos veces en la misma franja) */
export const RESERVATION_DURATION_MINUTES = 90;

export const resolveReservationMode = (value: string | null | undefined): ReservationMode => (value === 'AUTO' ? 'AUTO' : 'MANUAL');

/** "8:00 pm", "8 pm", "8:30 p. m.", "20:00", "20h", "8pm" -> { hour: 20, minute: 0 } */
export function parseReservationTime(text: string | null | undefined): { hour: number; minute: number } | null {
  const value = (text ?? '').toLowerCase().replace(/\s+/g, ' ').trim();
  const match = /(\d{1,2})(?:[:.h](\d{2}))?\s*(a\.?\s?m\.?|p\.?\s?m\.?|de la mañana|de la tarde|de la noche)?/.exec(value);
  if (!match) return null;
  let hour = Number(match[1]);
  const minute = Number(match[2] ?? 0);
  const suffix = match[3] ?? '';
  if (minute > 59 || hour > 23) return null;
  const pm = /^p|tarde|noche/.test(suffix);
  const am = /^a|mañana/.test(suffix);
  if (pm && hour < 12) hour += 12;
  if (am && hour === 12) hour = 0;
  // Sin a. m./p. m., de 1 a 6 es de la tarde ("a las 3" en un restaurante)
  if (!suffix && hour >= 1 && hour <= 6) hour += 12;
  return { hour, minute };
}

/** Fecha del local (AAAA-MM-DD) de un instante */
export function localDateOf(date: Date, timeZone = RESTAURANT_TIMEZONE): string {
  return date.toLocaleDateString('en-CA', { timeZone });
}

/**
 * Fecha de la reserva: la que dio la IA (AAAA-MM-DD), "hoy"/"mañana"/"pasado mañana", o hoy si no
 * vino. Una fecha inválida: null.
 */
export function resolveReservationDate(text: string | null | undefined, now = new Date(), timeZone = RESTAURANT_TIMEZONE): string | null {
  const value = (text ?? '').trim().toLowerCase();
  const today = localDateOf(now, timeZone);
  const plusDays = (days: number) => localDateOf(new Date(now.getTime() + days * 86_400_000), timeZone);
  if (!value || value === 'hoy') return today;
  if (value === 'mañana' || value === 'manana') return plusDays(1);
  if (value === 'pasado mañana' || value === 'pasado manana') return plusDays(2);
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!iso) return null;
  const check = new Date(Date.UTC(+iso[1], +iso[2] - 1, +iso[3]));
  return check.getUTCMonth() === +iso[2] - 1 && check.getUTCDate() === +iso[3] ? value : null;
}

/** Instante UTC de una fecha y hora del local */
export function localDateTime(date: string, hour: number, minute: number, timeZone = RESTAURANT_TIMEZONE): Date {
  const [y, m, d] = date.split('-').map(Number);
  const guess = Date.UTC(y, m - 1, d, hour, minute);
  const offset = timeZoneOffsetMinutes(new Date(guess), timeZone);
  return new Date(guess - offset * 60_000);
}

/** Cierra la frase sin duplicar el punto de "p. m." */
export const sentence = (text: string) => (text.endsWith('.') ? text : `${text}.`);

/** "sábado 30 de noviembre a las 8:00 p. m." en la hora del local */
export function formatReservationWhen(date: Date, timeZone = RESTAURANT_TIMEZONE): string {
  const day = date.toLocaleDateString('es-CO', { timeZone, weekday: 'long', day: 'numeric', month: 'long' });
  const time = date.toLocaleTimeString('es-CO', { timeZone, hour: 'numeric', minute: '2-digit' });
  return `${day} a las ${time}`;
}

export interface TableOption {
  id: string;
  number: string;
  seats: number;
  label?: string | null;
  isActive?: boolean;
  branchId?: string | null;
}

/**
 * Mejor mesa para el grupo: activa, libre y con sillas suficientes, la más pequeña que alcanza (pareja
 * -> mesa de 2, grupo de 6 -> mesa de 6). Empate: por número. Ninguna alcanza: null.
 */
export function pickTable<T extends TableOption>(tables: T[], partySize: number, busyTableIds: Set<string> = new Set()): T | null {
  return (
    tables
      .filter((table) => table.isActive !== false && !busyTableIds.has(table.id) && table.seats >= partySize)
      .sort((a, b) => a.seats - b.seats || a.number.localeCompare(b.number, 'es', { numeric: true }))[0] ?? null
  );
}

/** Mesas de una sede: las de esa sede y las que no tienen sede asignada */
export const tablesForBranch = <T extends TableOption>(tables: T[], branchId: string | null | undefined): T[] =>
  branchId ? tables.filter((table) => !table.branchId || table.branchId === branchId) : tables;

type ReservationDb = {
  restaurantTable: Pick<Prisma.TransactionClient['restaurantTable'], 'findMany'>;
  reservation: Pick<Prisma.TransactionClient['reservation'], 'findMany'>;
};

type AvailabilityInput = {
  restaurantId: string;
  branchId?: string | null;
  partySize: number;
  reservedAt: Date;
  durationMinutes?: number;
  excludeReservationId?: string;
};

/**
 * Mesas activas de la sede y las ocupadas en esa franja: las reservas PENDING o CONFIRMED con mesa
 * que se cruzan con [hora, hora + duración) ocupan su mesa.
 */
async function tablesAndBusy(db: ReservationDb, input: AvailabilityInput): Promise<{ tables: TableOption[]; busy: Set<string> }> {
  const duration = (input.durationMinutes ?? RESERVATION_DURATION_MINUTES) * 60_000;
  const tables = tablesForBranch(
    await db.restaurantTable.findMany({
      where: { restaurantId: input.restaurantId, isActive: true },
      select: { id: true, number: true, seats: true, label: true, isActive: true, branchId: true },
    }),
    input.branchId,
  );
  if (tables.length === 0) return { tables, busy: new Set() };
  const overlapping = await db.reservation.findMany({
    where: {
      restaurantId: input.restaurantId,
      status: { in: ['PENDING', 'CONFIRMED'] },
      tableId: { not: null },
      reservedAt: { gt: new Date(input.reservedAt.getTime() - duration), lt: new Date(input.reservedAt.getTime() + duration) },
      ...(input.excludeReservationId ? { id: { not: input.excludeReservationId } } : {}),
    },
    select: { tableId: true },
  });
  return { tables, busy: new Set(overlapping.map((r) => r.tableId).filter((id): id is string => Boolean(id))) };
}

/** Mesa libre para el grupo en esa franja: la que mejor encaja por sillas (pickTable) */
export async function findAvailableTable(db: ReservationDb, input: AvailabilityInput): Promise<{ table: TableOption | null; hasTables: boolean }> {
  const { tables, busy } = await tablesAndBusy(db, input);
  if (tables.length === 0) return { table: null, hasTables: false };
  return { table: pickTable(tables, input.partySize, busy), hasTables: true };
}

/** Todas las mesas libres con sillas suficientes en esa franja (formulario web), de la más pequeña a la más grande */
export async function listAvailableTables(db: ReservationDb, input: AvailabilityInput): Promise<TableOption[]> {
  const { tables, busy } = await tablesAndBusy(db, input);
  return tables
    .filter((table) => table.isActive !== false && !busy.has(table.id) && table.seats >= input.partySize)
    .sort((a, b) => a.seats - b.seats || a.number.localeCompare(b.number, 'es', { numeric: true }));
}

export type ReservationDecision =
  | { kind: 'CONFIRMED'; table: TableOption }
  | { kind: 'PENDING'; reason: 'MANUAL' | 'NO_TABLE'; table: TableOption | null }
  | { kind: 'OUTSIDE_HOURS' }
  | { kind: 'PAST' };

/**
 * Qué pasa con la solicitud:
 * - hora pasada: se pide otra (en los dos modos);
 * - MANUAL: por confirmar (con la mesa sugerida, si hay);
 * - AUTO: fuera del horario se sugiere otra hora; con mesa libre se confirma; sin mesa queda por confirmar.
 */
export function decideReservation(input: {
  mode: ReservationMode;
  reservedAt: Date;
  now?: Date;
  businessHours: unknown;
  table: TableOption | null;
}): ReservationDecision {
  const now = input.now ?? new Date();
  if (input.reservedAt.getTime() <= now.getTime()) return { kind: 'PAST' };
  if (input.mode === 'MANUAL') return { kind: 'PENDING', reason: 'MANUAL', table: input.table };
  if (!isWithinBusinessHours(readBusinessHours(input.businessHours), input.reservedAt)) return { kind: 'OUTSIDE_HOURS' };
  return input.table ? { kind: 'CONFIRMED', table: input.table } : { kind: 'PENDING', reason: 'NO_TABLE', table: null };
}

const tableText = (table: TableOption, partySize: number) =>
  `la mesa ${table.number}${table.seats !== partySize ? ` (para ${table.seats})` : ''}`;

/** Respuesta del bot según la decisión */
export function buildReservationReply(
  decision: ReservationDecision,
  details: { partySize: number; reservedAt: Date; branchName?: string | null; businessHours?: unknown },
): string {
  const when = formatReservationWhen(details.reservedAt);
  const people = `${details.partySize} ${details.partySize === 1 ? 'persona' : 'personas'}`;
  const where = details.branchName ? ` en la sede ${details.branchName}` : '';
  switch (decision.kind) {
    case 'CONFIRMED':
      return `✅ ¡Listo! Tu reserva quedó *confirmada* para el ${when}, ${people}${where}. Te asignamos ${tableText(decision.table, details.partySize)}. ¡Te esperamos!`;
    case 'PENDING':
      return decision.reason === 'NO_TABLE'
        ? `En este momento no tenemos una mesa libre para ${people} el ${sentence(when)} Dejamos tu solicitud *por confirmar* y el restaurante te escribe por aquí en instantes; si prefieres, dime otra hora.`
        : `📅 Recibimos tu solicitud de reserva para el ${when}, ${people}${where}. Queda *por confirmar*: el restaurante te confirma por este mismo WhatsApp en instantes.`;
    case 'OUTSIDE_HOURS': {
      const hours = readBusinessHours(details.businessHours);
      const schedule = hours ? formatScheduleLines(hours) : [];
      return `A esa hora no estamos atendiendo.${schedule.length ? ` Nuestro horario:\n${schedule.join('\n')}\n\n` : ' '}¿Te sirve otra hora dentro del horario?`;
    }
    case 'PAST':
      return 'Esa hora ya pasó. ¿Para qué día y hora te reservo?';
  }
}

/** Aviso por WhatsApp cuando el local confirma o rechaza desde el panel */
export function buildReservationDecisionMessage(
  status: 'CONFIRMED' | 'REJECTED',
  details: { partySize: number; reservedAt: Date; tableNumber?: string | null; reason?: string | null },
): string {
  const when = formatReservationWhen(details.reservedAt);
  if (status === 'CONFIRMED') {
    const table = details.tableNumber ? ` en la mesa ${details.tableNumber}` : '';
    return `✅ ¡Tu reserva está confirmada! Te esperamos el ${when}${table}, ${details.partySize} ${details.partySize === 1 ? 'persona' : 'personas'}.`;
  }
  const reason = details.reason?.trim() ? ` (${details.reason.trim()})` : '';
  return `Lo sentimos, no pudimos confirmar tu reserva para el ${sentence(`${when}${reason}`)} Si quieres, escríbenos y buscamos otro horario.`;
}

