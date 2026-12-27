import { FeatureGuard, RequiresFeature } from '../plans/feature.guard';
import { Res, StreamableFile, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { RequirePermissions } from '../permissions/permissions.decorator';
import { ThrottlerGuard } from '@nestjs/throttler';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../auth/strategies/jwt.strategy';
import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
  Query,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { OrdersService } from './orders.service';
import { CreateOrderDto, WEB_MENU_CHANNEL } from './dto/create-order.dto';
import { UpdateOrderDto } from './dto/update-order.dto';
import { DispatchOrderDto } from './dto/dispatch-order.dto';
import { SetDeliveryFeeDto } from './dto/set-delivery-fee.dto';
import { orderViewFor } from './order-visibility';

@Controller('orders')
export class OrdersController {
  constructor(private readonly ordersService: OrdersService) {}

  // Público: los clientes hacen pedidos desde el menú web.
  // Limitado por IP para evitar inundaciones de pedidos falsos.
  // El canal lo fija el servidor: un pedido de este endpoint siempre es de la carta (exige Ley 1581)
  // y no puede hacerse pasar por uno del bot (WHATSAPP).
  @UseGuards(ThrottlerGuard)
  @Post()
  create(@Body() createOrderDto: CreateOrderDto) {
    return this.ordersService.create({ ...createOrderDto, channel: WEB_MENU_CHANNEL });
  }

  // Reporte contable .xlsx (?from=AAAA-MM-DD&to=AAAA-MM-DD, hora de Colombia; por defecto el mes en curso).
  // Datos financieros: exige reports.view (la cocina queda fuera). Antes de ':id' para no confundirse.
  @UseGuards(JwtAuthGuard)
  @RequirePermissions('reports.view')
  @Get('export/excel')
  async exportExcel(
    @CurrentUser() user: AuthenticatedUser,
    @Res({ passthrough: true }) res: Response,
    @Query('restaurantId') restaurantId?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    const { buffer, filename } = await this.ordersService.exportExcel(user, restaurantId, from, to);
    res.set({
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="${filename}"`,
      'Cache-Control': 'no-store',
    });
    return new StreamableFile(buffer);
  }

  // A partir de aquí todo exige sesión y queda limitado al restaurante del usuario.
  // Cada ruta exige su permiso de perfil; un usuario con sede asignada solo ve y opera su sede.
  @UseGuards(JwtAuthGuard)
  @RequirePermissions('orders.view')
  @Get()
  async findAll(
    @CurrentUser() user: AuthenticatedUser,
    @Query('restaurantId') restaurantId?: string,
    // Por defecto la jornada activa sin archivados; ?scope=all trae el historial completo
    @Query('scope') scope?: string,
  ) {
    // Sin permiso para ver importes (p. ej. cocina) los pedidos salen sin total, precios ni subtotales
    return orderViewFor(user, await this.ordersService.findAll(user, restaurantId, scope));
  }

  // Métricas de ventas del dashboard (?days=7|30|90). Exige reports.view: la cocina no ve importes.
  // Antes de ':id' para no confundirse.
  @UseGuards(JwtAuthGuard, FeatureGuard)
  @RequiresFeature('analytics')
  @RequirePermissions('reports.view')
  @Get('metrics')
  salesMetrics(
    @CurrentUser() user: AuthenticatedUser,
    @Query('restaurantId') restaurantId?: string,
    @Query('days') days?: string,
  ) {
    return this.ordersService.salesMetrics(user, restaurantId, days);
  }

    // Botones rápidos de domicilio del Kanban (montos sugeridos y sedes). Antes de ':id' para no confundirse.
  @UseGuards(JwtAuthGuard)
  @RequirePermissions('orders.view')
  @Get('delivery-fee-options')
  deliveryFeeOptions(@CurrentUser() user: AuthenticatedUser, @Query('restaurantId') restaurantId?: string) {
    return this.ordersService.deliveryFeeOptions(user, restaurantId);
  }

  // Comanda / ticket para la impresora térmica (la cocina, sin importes)
  @UseGuards(JwtAuthGuard, FeatureGuard)
  @RequiresFeature('pdfTickets', 'order')
  @RequirePermissions('orders.view')
  @Get(':id/receipt')
  receipt(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.ordersService.receipt(id, user);
  }

  // Comprobante PDF (soporte interno, no es factura electrónica). Los importes se ocultan a quien no pueda verlos.
  @UseGuards(JwtAuthGuard, FeatureGuard)
  @RequiresFeature('pdfTickets', 'order')
  @RequirePermissions('orders.view')
  @Get(':id/receipt/pdf')
  async receiptPdf(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string, @Res({ passthrough: true }) res: Response) {
    const { buffer, filename } = await this.ordersService.receiptPdf(id, user);
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${filename}"`,
      'Cache-Control': 'no-store',
    });
    return new StreamableFile(buffer);
  }

  @UseGuards(JwtAuthGuard)
  @RequirePermissions('orders.view')
  @Get(':id')
  async findOne(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return orderViewFor(user, await this.ordersService.findOne(id, user));
  }

  @UseGuards(JwtAuthGuard)
  // Editar el pedido (ítems, importes): solo Caja/Administrador (orders.manage + pos.use); Cocina no
  @RequirePermissions('orders.manage', 'pos.use')
  @Patch(':id')
  async update(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() updateOrderDto: UpdateOrderDto,
  ) {
    return orderViewFor(user, await this.ordersService.update(id, updateOrderDto, user));
  }

  @UseGuards(JwtAuthGuard)
  @RequirePermissions('orders.manage')
  @Patch(':id/status')
  async updateStatus(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body('status') status: string,
    @Body('estimatedMinutes') estimatedMinutes?: number,
  ) {
    return orderViewFor(user, await this.ordersService.updateOrderStatus(id, status, user, estimatedMinutes));
  }

  // Despacho a domicilio desde el KDS: asigna repartidor y avisa por WhatsApp al cliente y al repartidor
  @UseGuards(JwtAuthGuard)
  @RequirePermissions('orders.manage')
  @Post(':id/dispatch')
  @HttpCode(HttpStatus.OK)
  async dispatch(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string, @Body() dto: DispatchOrderDto) {
    return orderViewFor(user, await this.ordersService.dispatch(id, dto, user));
  }

  // Domicilio definido en el Kanban (botón rápido): recalcula el total, avisa al cliente por WhatsApp y
  // deja el pedido en su estado (Pendientes sigue en Pendientes). Exige orders.manage.
  @UseGuards(JwtAuthGuard)
  @RequirePermissions('orders.manage')
  @Patch(':id/delivery-fee')
  async setDeliveryFee(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string, @Body() dto: SetDeliveryFeeDto) {
    return orderViewFor(user, await this.ordersService.setDeliveryFee(id, dto, user));
  }

  // "Entregado / Archivar": saca del Kanban un pedido despachado o cancelado (no lo borra)
  @UseGuards(JwtAuthGuard)
  @RequirePermissions('orders.manage')
  @Patch(':id/archive')
  async archive(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return orderViewFor(user, await this.ordersService.archive(id, user));
  }

  // Pago validado por el local (comprobante de Nequi, transferencia...): exige orders.manage + pos.use (Caja, no Cocina)
  @UseGuards(JwtAuthGuard)
  @RequirePermissions('orders.manage', 'pos.use')
  @Post(':id/confirm-payment')
  @HttpCode(HttpStatus.OK)
  async confirmPayment(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return orderViewFor(user, await this.ordersService.confirmManualPayment(id, user));
  }

  @UseGuards(JwtAuthGuard)
  @RequirePermissions('orders.manage', 'orders.cancel')
  @Delete(':id')
  remove(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.ordersService.remove(id, user);
  }
}
