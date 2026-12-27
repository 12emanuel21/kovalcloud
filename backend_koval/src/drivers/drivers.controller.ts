import { RequirePermissions } from '../permissions/permissions.decorator';
import { Body, Controller, Delete, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { TenantGuard } from '../auth/guards/tenant.guard';
import { TenantParam } from '../auth/decorators/tenant-param.decorator';
import { DriversService } from './drivers.service';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../auth/strategies/jwt.strategy';
import { CreateDriverDto, UpdateDriverDto } from './dto/driver.dto';

/**
 * Domiciliarios del restaurante (Ajustes > Repartidores). TenantGuard valida :id.
 * Gestionarlos: settings.edit. Listarlos: orders.manage (modal de despacho del KDS).
 */
@Controller('restaurants/:id/drivers')
@UseGuards(JwtAuthGuard, TenantGuard)
@RequirePermissions('settings.edit')
@TenantParam('id')
export class DriversController {
  constructor(private readonly driversService: DriversService) {}

  /** ?active=true: solo los activos (los que ofrece el KDS) */
  @Get()
  @RequirePermissions('orders.manage')
  list(@Param('id') restaurantId: string, @CurrentUser() user: AuthenticatedUser, @Query('active') active?: string) {
    // Un usuario con sede asignada solo ve sus repartidores (y los que no tienen sede)
    const branchId = user?.branchId ?? null;
    return this.driversService.list(restaurantId, active === 'true', branchId);
  }

  @Post()
  create(@Param('id') restaurantId: string, @Body() dto: CreateDriverDto) {
    return this.driversService.create(restaurantId, dto);
  }

  @Patch(':driverId')
  update(@Param('id') restaurantId: string, @Param('driverId') driverId: string, @Body() dto: UpdateDriverDto) {
    return this.driversService.update(restaurantId, driverId, dto);
  }

  @Delete(':driverId')
  remove(@Param('id') restaurantId: string, @Param('driverId') driverId: string) {
    return this.driversService.remove(restaurantId, driverId);
  }
}
