import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { OrdersService } from '../orders/orders.service';
import { OrdersGateway } from '../orders/orders.gateway';
import { MetaWhatsAppService } from '../meta-whatsapp/meta-whatsapp.service';
import { activeBranchesOf } from '../branches/branch-routing';
import { toWhatsAppNumber } from '../restaurants/whatsapp-bot-number';
import {
  RESERVATION_DURATION_MINUTES,
  decideReservation,
  formatReservationWhen,
  listAvailableTables,
  localDateTime,
  resolveReservationDate,
  resolveReservationMode,
  sentence,
  type TableOption,
} from './reservation-engine';
import { buildDepositLines, buildPreOrder, depositFor, formatPreOrderLines, type PreOrderItem } from './reservation-preorder';
import type { CreatePublicReservationDto } from './dto/public-reservation.dto';

const restaurantSelect = {
  id: true,
  name: true,
  slug: true,
  logoUrl: true,
  reservationsEnabled: true,
  reservationMode: true,
  reservationDepositPercent: true,
  businessHours: true,
  paymentDetails: true,
  whatsappPhoneId: true,
  whatsappToken: true,
} as const;

type PublicRestaurant = Prisma.RestaurantGetPayload<{ select: typeof restaurantSelect }>;

/** "20:30" -> { hour: 20, minute: 30 } */
const parseClock = (time: string) => {
  const [hour, minute] = time.split(':').map(Number);
  return { hour, minute };
};

/**
 * Mensaje de la reserva web (WhatsApp al cliente y respuesta del formulario): mesa, fecha, platos por
 * puesto o para compartir, subtotal, adelanto y medios de pago.
 */
export function buildWebReservationMessage(input: {
  restaurantName: string;
  status: 'CONFIRMED' | 'PENDING';
  reservedAt: Date;
  partySize: number;
  table?: { number: string; seats: number } | null;
  branchName?: string | null;
  items: PreOrderItem[];
  subtotal: number;
  depositAmount: number;
  depositPercent: number;
  paymentDetails?: string | null;
}): string {
  const people = `${input.partySize} ${input.partySize === 1 ? 'persona' : 'personas'}`;
  const header =
    input.status === 'CONFIRMED'
      ? `✅ ¡Tu reserva en ${input.restaurantName} quedó *confirmada*!`
      : `📅 Recibimos tu reserva en ${input.restaurantName}. Queda *por confirmar*: te escribimos por aquí en instantes.`;
  return [
    header,
    '',
    sentence(`🗓️ Para ${people} el ${formatReservationWhen(input.reservedAt)}`),
    ...(input.table ? [`🪑 Mesa ${input.table.number} (${input.table.seats} ${input.table.seats === 1 ? 'puesto' : 'puestos'})`] : []),
    ...(input.branchName ? [`📍 Sede ${input.branchName}`] : []),
    ...(input.items.length ? ['', '*Comida pre-ordenada:*', ...formatPreOrderLines(input.items), ''] : []),
    ...buildDepositLines(input),
  ]
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Reservas desde la carta web (/menu/<slug>/reserve): opciones (sedes, mesas libres, % de adelanto)
 * y creación con pre-pedido opcional. Público: solo restaurantes con reservas activadas.
 */
@Injectable()
export class PublicReservationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly orders: OrdersService,
    private readonly gateway: OrdersGateway,
    private readonly whatsapp: MetaWhatsAppService,
  ) {}

  private async findRestaurant(slug: string): Promise<PublicRestaurant> {
    const restaurant = await this.prisma.restaurant.findUnique({ where: { slug }, select: restaurantSelect });
    if (!restaurant) throw new NotFoundException('Restaurante no encontrado');
    if (!restaurant.reservationsEnabled) throw new BadRequestException('Este restaurante no está tomando reservas en línea por ahora');
    return restaurant;
  }

  /** Fecha y hora del local; null si no vienen completas */
  private reservedAtOf(date?: string, time?: string): Date | null {
    if (!date || !time || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return null;
    const day = resolveReservationDate(date);
    if (!day) return null;
    const { hour, minute } = parseClock(time);
    return localDateTime(day, hour, minute);
  }

  /** Sede de la reserva: obligatoria con 2 o más; con una sola, esa */
  private async resolveBranch(restaurantId: string, branchId: string | null | undefined) {
    const branches = await activeBranchesOf(this.prisma, restaurantId);
    if (branches.length === 0) return { branches, branch: null };
    if (branches.length === 1) return { branches, branch: branches[0] };
    const branch = branches.find((b) => b.id === branchId) ?? null;
    return { branches, branch };
  }

  /** GET /public/menu/:slug/reservation-options: sedes, % de adelanto y mesas libres para esa franja */
  async options(slug: string, query: { date?: string; time?: string; partySize?: string; branchId?: string }) {
    const restaurant = await this.findRestaurant(slug);
    const { branches, branch } = await this.resolveBranch(restaurant.id, query.branchId);
    const partySize = Math.max(1, Math.min(50, Math.floor(Number(query.partySize) || 0)));
    const reservedAt = this.reservedAtOf(query.date, query.time);
    const canSearch = Boolean(reservedAt && query.partySize && (branches.length < 2 || branch));
    const tables = canSearch
      ? await listAvailableTables(this.prisma, { restaurantId: restaurant.id, branchId: branch?.id ?? null, partySize, reservedAt: reservedAt! })
      : [];
    return {
      restaurant: { name: restaurant.name, slug: restaurant.slug, logoUrl: restaurant.logoUrl },
      mode: resolveReservationMode(restaurant.reservationMode),
      depositPercent: restaurant.reservationDepositPercent,
      branches: branches.map(({ id, name, address }) => ({ id, name, address })),
      tables: tables.map(({ id, number, seats, label }) => ({ id, number, seats, label: label ?? null })),
      past: reservedAt ? reservedAt.getTime() <= Date.now() : false,
    };
  }

  /** POST /public/menu/:slug/reservations */
  async create(slug: string, dto: CreatePublicReservationDto, now = new Date()) {
    const restaurant = await this.findRestaurant(slug);
    const customerPhone = toWhatsAppNumber(dto.customerPhone);
    if (!customerPhone) throw new BadRequestException('El celular no es válido (ej. 300 123 4567)');

    const { branches, branch } = await this.resolveBranch(restaurant.id, dto.branchId);
    if (branches.length > 1 && !branch) throw new BadRequestException('Elige la sede de tu reserva');

    const reservedAt = this.reservedAtOf(dto.date, dto.time);
    if (!reservedAt) throw new BadRequestException('La fecha u hora no son válidas');
    const partySize = dto.partySize;

    // La mesa elegida debe seguir libre y alcanzar para el grupo; sin elegir, la que mejor encaja
    const available = await listAvailableTables(this.prisma, {
      restaurantId: restaurant.id,
      branchId: branch?.id ?? null,
      partySize,
      reservedAt,
    });
    let table: TableOption | null = available[0] ?? null;
    if (dto.tableId) {
      table = available.find((t) => t.id === dto.tableId) ?? null;
      if (!table) throw new ConflictException('Esa mesa ya no está disponible para esa hora. Elige otra.');
    }

    const decision = decideReservation({
      mode: resolveReservationMode(restaurant.reservationMode),
      reservedAt,
      now,
      businessHours: restaurant.businessHours,
      table,
    });
    if (decision.kind === 'PAST') throw new BadRequestException('Esa hora ya pasó. Elige otra fecha u hora.');
    if (decision.kind === 'OUTSIDE_HOURS') throw new BadRequestException('A esa hora no estamos atendiendo. Elige otra hora dentro del horario.');

    // Pre-pedido con precios del menú (puestos de 1 a las sillas de la mesa o, sin mesa, las personas)
    const ids = [...new Set([...(dto.preOrder?.shared ?? []), ...(dto.preOrder?.seats ?? [])].map((line) => line.menuItemId))];
    const menuItems = ids.length
      ? await this.prisma.menuItem.findMany({
          where: { id: { in: ids }, restaurantId: restaurant.id },
          select: { id: true, name: true, price: true, isAvailable: true, deletedAt: true },
        })
      : [];
    const { items, subtotal } = buildPreOrder(dto.preOrder, menuItems, { seats: Math.max(table?.seats ?? 0, partySize) });
    const deposit = depositFor(subtotal, restaurant.reservationDepositPercent);

    const duplicate = await this.prisma.reservation.findFirst({
      where: { restaurantId: restaurant.id, customerPhone, reservedAt, status: { in: ['PENDING', 'CONFIRMED'] } },
      select: { id: true },
    });
    if (duplicate) throw new ConflictException('Ya tienes una reserva registrada para esa fecha y hora.');

    const status = decision.kind === 'CONFIRMED' ? 'CONFIRMED' : 'PENDING';
    const reservation = await this.prisma.reservation.create({
      data: {
        restaurantId: restaurant.id,
        branchId: branch?.id ?? null,
        tableId: table?.id ?? null,
        customerName: dto.customerName,
        customerPhone,
        partySize,
        reservedAt,
        durationMinutes: RESERVATION_DURATION_MINUTES,
        status,
        channel: 'WEB',
        notes: dto.notes?.trim() || null,
        ...(items.length ? { preOrderItems: items as unknown as Prisma.InputJsonValue } : {}),
        preOrderSubtotal: subtotal,
        depositAmount: deposit.depositAmount,
        depositStatus: deposit.depositStatus,
        ...(status === 'CONFIRMED' ? { decidedAt: now } : {}),
      },
    });
    this.gateway.emitReservationUpdated(restaurant.id, reservation);

    const message = buildWebReservationMessage({
      restaurantName: restaurant.name,
      status,
      reservedAt,
      partySize,
      table,
      branchName: branches.length > 1 ? branch?.name : null,
      items,
      subtotal,
      depositAmount: deposit.depositAmount,
      depositPercent: restaurant.reservationDepositPercent,
      paymentDetails: restaurant.paymentDetails,
    });
    // WhatsApp al cliente (queda en el Inbox): en segundo plano, la respuesta web no lo espera
    void this.orders
      .notifyCustomer({ restaurantId: restaurant.id, restaurant, customerPhone }, message)
      .then(() => this.whatsapp.recordBotMessage(restaurant.id, customerPhone, message))
      .catch(() => undefined);

    return {
      id: reservation.id,
      status,
      reservedAt,
      partySize,
      table: table ? { number: table.number, seats: table.seats } : null,
      branch: branch ? { id: branch.id, name: branch.name } : null,
      preOrderItems: items,
      preOrderSubtotal: subtotal,
      depositPercent: restaurant.reservationDepositPercent,
      depositAmount: deposit.depositAmount,
      depositStatus: deposit.depositStatus,
      paymentDetails: deposit.depositAmount > 0 ? restaurant.paymentDetails?.trim() || null : null,
      message,
    };
  }
}
