import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { OrdersService } from '../orders/orders.service';
import { OrdersGateway } from '../orders/orders.gateway';
import { MetaWhatsAppService } from '../meta-whatsapp/meta-whatsapp.service';
import { buildReservationDecisionMessage, findAvailableTable, formatReservationWhen } from './reservation-engine';
import { buildDepositLines } from './reservation-preorder';
import type { ConfirmReservationDto, CreateTableDto, RejectReservationDto, UpdateTableDto } from './dto/reservations.dto';

const tableSelect = { id: true, number: true, seats: true, label: true, isActive: true, branchId: true } as const;

/**
 * Mesas (con sus sillas) y reservas del local para el panel: el dueño confirma o rechaza las
 * reservas por confirmar y el cliente recibe el aviso por WhatsApp (queda también en el Inbox).
 */
@Injectable()
export class ReservationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly orders: OrdersService,
    private readonly gateway: OrdersGateway,
    private readonly whatsapp: MetaWhatsAppService,
  ) {}

  // ── Mesas ──

  listTables(restaurantId: string) {
    return this.prisma.restaurantTable.findMany({
      where: { restaurantId },
      select: tableSelect,
      orderBy: [{ isActive: 'desc' }, { number: 'asc' }],
    });
  }

  private async assertBranch(restaurantId: string, branchId: string | null | undefined) {
    if (!branchId) return;
    const branch = await this.prisma.branch.findFirst({ where: { id: branchId, restaurantId }, select: { id: true } });
    if (!branch) throw new BadRequestException('La sede no es de este restaurante');
  }

  /** El número de mesa no se repite en la misma sede (sin sede: en el local) */
  private async assertUniqueNumber(restaurantId: string, number: string, branchId: string | null, exceptId?: string) {
    const clash = await this.prisma.restaurantTable.findFirst({
      where: { restaurantId, branchId, number: { equals: number, mode: 'insensitive' }, ...(exceptId ? { id: { not: exceptId } } : {}) },
      select: { id: true },
    });
    if (clash) throw new ConflictException(`Ya existe la mesa ${number}`);
  }

  async createTable(restaurantId: string, dto: CreateTableDto) {
    await this.assertBranch(restaurantId, dto.branchId);
    await this.assertUniqueNumber(restaurantId, dto.number, dto.branchId ?? null);
    return this.prisma.restaurantTable.create({
      data: {
        restaurantId,
        number: dto.number,
        seats: dto.seats,
        label: dto.label?.trim() || null,
        branchId: dto.branchId ?? null,
        isActive: dto.isActive ?? true,
      },
      select: tableSelect,
    });
  }

  private async findTable(restaurantId: string, tableId: string) {
    const table = await this.prisma.restaurantTable.findFirst({ where: { id: tableId, restaurantId }, select: tableSelect });
    if (!table) throw new NotFoundException('Mesa no encontrada');
    return table;
  }

  async updateTable(restaurantId: string, tableId: string, dto: UpdateTableDto) {
    const table = await this.findTable(restaurantId, tableId);
    if (dto.branchId !== undefined) await this.assertBranch(restaurantId, dto.branchId);
    if (dto.number !== undefined || dto.branchId !== undefined) {
      await this.assertUniqueNumber(
        restaurantId,
        dto.number ?? table.number,
        dto.branchId === undefined ? table.branchId : dto.branchId,
        tableId,
      );
    }
    return this.prisma.restaurantTable.update({
      where: { id: tableId },
      data: {
        number: dto.number,
        seats: dto.seats,
        label: dto.label === undefined ? undefined : dto.label?.trim() || null,
        branchId: dto.branchId,
        isActive: dto.isActive,
      },
      select: tableSelect,
    });
  }

  /** Borrar una mesa: sus reservas se conservan (sin mesa asignada) */
  async removeTable(restaurantId: string, tableId: string) {
    await this.findTable(restaurantId, tableId);
    await this.prisma.restaurantTable.delete({ where: { id: tableId } });
    return { deleted: true };
  }

  // ── Reservas ──

  /** Por confirmar primero; luego las próximas (desde hace 3 h) y, con scope=all, el historial */
  async listReservations(restaurantId: string, scope?: string) {
    const since = new Date(Date.now() - 3 * 60 * 60 * 1000);
    return this.prisma.reservation.findMany({
      where: { restaurantId, ...(scope === 'all' ? {} : { OR: [{ status: 'PENDING' }, { reservedAt: { gte: since } }] }) },
      include: { table: { select: tableSelect }, branch: { select: { id: true, name: true } } },
      orderBy: [{ reservedAt: 'asc' }],
      take: 300,
    });
  }

  private async findReservation(restaurantId: string, reservationId: string) {
    const reservation = await this.prisma.reservation.findFirst({
      where: { id: reservationId, restaurantId },
      include: { table: { select: tableSelect } },
    });
    if (!reservation) throw new NotFoundException('Reserva no encontrada');
    return reservation;
  }

  /**
   * Confirma una reserva por confirmar (en la mesa elegida o, si no tiene, en la mejor libre) y avisa
   * al cliente. Solo una vez: dos clics a la vez no mandan dos mensajes.
   */
  async confirm(restaurantId: string, reservationId: string, dto: ConfirmReservationDto) {
    const reservation = await this.findReservation(restaurantId, reservationId);
    if (reservation.status !== 'PENDING') throw new ConflictException('La reserva ya no está por confirmar');

    let tableId = dto.tableId === undefined ? reservation.tableId : dto.tableId;
    if (dto.tableId) {
      const table = await this.findTable(restaurantId, dto.tableId);
      if (!table.isActive) throw new BadRequestException('Esa mesa está desactivada');
    } else if (!tableId) {
      const { table } = await findAvailableTable(this.prisma, {
        restaurantId,
        branchId: reservation.branchId,
        partySize: reservation.partySize,
        reservedAt: reservation.reservedAt,
        durationMinutes: reservation.durationMinutes,
        excludeReservationId: reservation.id,
      });
      tableId = table?.id ?? null;
    }

    const { count } = await this.prisma.reservation.updateMany({
      where: { id: reservationId, restaurantId, status: 'PENDING' },
      data: { status: 'CONFIRMED', tableId, decidedAt: new Date() },
    });
    if (count === 0) throw new ConflictException('La reserva ya no está por confirmar');
    const updated = await this.findReservation(restaurantId, reservationId);
    const confirmation = buildReservationDecisionMessage('CONFIRMED', {
      partySize: updated.partySize,
      reservedAt: updated.reservedAt,
      tableNumber: updated.table?.number,
    });
    // Con comida pre-ordenada y adelanto pendiente: se le recuerda el abono y los medios de pago
    const depositReminder = updated.depositStatus === 'PENDING' ? await this.depositReminder(restaurantId, updated) : [];
    await this.notify(restaurantId, updated.customerPhone, [confirmation, ...depositReminder].join('\n\n'));
    this.gateway.emitReservationUpdated(restaurantId, updated);
    return updated;
  }

  async reject(restaurantId: string, reservationId: string, dto: RejectReservationDto) {
    const reservation = await this.findReservation(restaurantId, reservationId);
    if (reservation.status !== 'PENDING' && reservation.status !== 'CONFIRMED') {
      throw new ConflictException('La reserva ya fue rechazada o cancelada');
    }
    const reason = dto.reason?.trim() || null;
    const { count } = await this.prisma.reservation.updateMany({
      where: { id: reservationId, restaurantId, status: { in: ['PENDING', 'CONFIRMED'] } },
      data: { status: 'REJECTED', rejectionReason: reason, decidedAt: new Date() },
    });
    if (count === 0) throw new ConflictException('La reserva ya fue rechazada o cancelada');
    const updated = await this.findReservation(restaurantId, reservationId);
    await this.notify(restaurantId, updated.customerPhone, buildReservationDecisionMessage('REJECTED', {
      partySize: updated.partySize,
      reservedAt: updated.reservedAt,
      reason,
    }));
    this.gateway.emitReservationUpdated(restaurantId, updated);
    return updated;
  }

  private async depositReminder(
    restaurantId: string,
    reservation: { preOrderSubtotal?: number | null; depositAmount?: number | null },
  ): Promise<string[]> {
    const restaurant = await this.prisma.restaurant.findUnique({
      where: { id: restaurantId },
      select: { reservationDepositPercent: true, paymentDetails: true },
    });
    const lines = buildDepositLines({
      subtotal: reservation.preOrderSubtotal ?? 0,
      depositAmount: reservation.depositAmount ?? 0,
      depositPercent: restaurant?.reservationDepositPercent ?? 0,
      paymentDetails: restaurant?.paymentDetails,
    });
    return lines.length ? [lines.join('\n')] : [];
  }

  /**
   * "Marcar adelanto pagado": el local recibió el abono de la comida pre-ordenada. Solo una vez (dos
   * clics no mandan dos avisos) y solo si había un adelanto pendiente.
   */
  async markDepositPaid(restaurantId: string, reservationId: string) {
    const reservation = await this.findReservation(restaurantId, reservationId);
    if (reservation.depositStatus !== 'PENDING') throw new ConflictException('Esta reserva no tiene un adelanto pendiente');
    const { count } = await this.prisma.reservation.updateMany({
      where: { id: reservationId, restaurantId, depositStatus: 'PENDING' },
      data: { depositStatus: 'PAID' },
    });
    if (count === 0) throw new ConflictException('Esta reserva no tiene un adelanto pendiente');
    const updated = await this.findReservation(restaurantId, reservationId);
    const amount = Math.round(updated.depositAmount).toLocaleString('es-CO');
    await this.notify(
      restaurantId,
      updated.customerPhone,
      `✅ Recibimos tu adelanto de $${amount} para tu reserva del ${formatReservationWhen(updated.reservedAt)}. ¡Tu comida quedará lista! 🍽️`,
    );
    this.gateway.emitReservationUpdated(restaurantId, updated);
    return updated;
  }

  /** WhatsApp al cliente por el canal del local; también queda en el chat (Inbox y contexto del bot) */
  private async notify(restaurantId: string, customerPhone: string, text: string) {
    const restaurant = await this.prisma.restaurant.findUnique({
      where: { id: restaurantId },
      select: { whatsappPhoneId: true, whatsappToken: true },
    });
    await this.orders.notifyCustomer({ restaurantId, restaurant, customerPhone }, text);
    await this.whatsapp.recordBotMessage(restaurantId, customerPhone, text);
  }
}
