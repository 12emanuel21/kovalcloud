import { FeatureGuard, RequiresFeature } from '../plans/feature.guard';
import { Body, Controller, Delete, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { Role } from '@prisma/client';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { TenantGuard } from '../auth/guards/tenant.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { TenantParam } from '../auth/decorators/tenant-param.decorator';
import { ReservationsService } from './reservations.service';
import { PublicReservationsService } from './public-reservations.service';
import { CreatePublicReservationDto } from './dto/public-reservation.dto';
import { ThrottlerGuard } from '@nestjs/throttler';
import { ConfirmReservationDto, CreateTableDto, RejectReservationDto, UpdateTableDto } from './dto/reservations.dto';

/** Mesas del local con sus sillas (Ajustes > Mesas y reservas): OWNER o SUPERADMIN del local */
@Controller('restaurants/:id/tables')
@UseGuards(JwtAuthGuard, RolesGuard, TenantGuard, FeatureGuard)
@RequiresFeature('reservations')
@Roles(Role.OWNER, Role.SUPERADMIN)
@TenantParam('id')
export class TablesController {
  constructor(private readonly reservations: ReservationsService) {}

  @Get()
  list(@Param('id') restaurantId: string) {
    return this.reservations.listTables(restaurantId);
  }

  @Post()
  create(@Param('id') restaurantId: string, @Body() dto: CreateTableDto) {
    return this.reservations.createTable(restaurantId, dto);
  }

  @Patch(':tableId')
  update(@Param('id') restaurantId: string, @Param('tableId') tableId: string, @Body() dto: UpdateTableDto) {
    return this.reservations.updateTable(restaurantId, tableId, dto);
  }

  @Delete(':tableId')
  remove(@Param('id') restaurantId: string, @Param('tableId') tableId: string) {
    return this.reservations.removeTable(restaurantId, tableId);
  }
}

/** Reservas del local: lista y confirmar / rechazar (con aviso al cliente por WhatsApp) */
@Controller('restaurants/:id/reservations')
@UseGuards(JwtAuthGuard, RolesGuard, TenantGuard, FeatureGuard)
@RequiresFeature('reservations')
@Roles(Role.OWNER, Role.SUPERADMIN)
@TenantParam('id')
export class ReservationsController {
  constructor(private readonly reservations: ReservationsService) {}

  @Get()
  list(@Param('id') restaurantId: string, @Query('scope') scope?: string) {
    return this.reservations.listReservations(restaurantId, scope);
  }

  @Patch(':reservationId/confirm')
  confirm(@Param('id') restaurantId: string, @Param('reservationId') reservationId: string, @Body() dto: ConfirmReservationDto) {
    return this.reservations.confirm(restaurantId, reservationId, dto);
  }

  /** "Marcar adelanto pagado" (reserva con comida pre-ordenada) */
  @Patch(':reservationId/deposit-paid')
  depositPaid(@Param('id') restaurantId: string, @Param('reservationId') reservationId: string) {
    return this.reservations.markDepositPaid(restaurantId, reservationId);
  }

  @Patch(':reservationId/reject')
  reject(@Param('id') restaurantId: string, @Param('reservationId') reservationId: string, @Body() dto: RejectReservationDto) {
    return this.reservations.reject(restaurantId, reservationId, dto);
  }
}

/**
 * Reserva desde la carta web (/menu/<slug>/reserve), sin sesión: sedes, mesas libres y % de adelanto,
 * y la reserva con platos por puesto o para compartir (precios del menú, nunca del cliente).
 */
@Controller('public/menu/:slug')
@UseGuards(FeatureGuard)
@RequiresFeature('reservations')
export class PublicReservationsController {
  constructor(private readonly reservations: PublicReservationsService) {}

  @Get('reservation-options')
  options(
    @Param('slug') slug: string,
    @Query('date') date?: string,
    @Query('time') time?: string,
    @Query('partySize') partySize?: string,
    @Query('branchId') branchId?: string,
  ) {
    return this.reservations.options(slug, { date, time, partySize, branchId });
  }

  @Post('reservations')
  @UseGuards(ThrottlerGuard)
  create(@Param('slug') slug: string, @Body() dto: CreatePublicReservationDto) {
    return this.reservations.create(slug, dto);
  }
}
