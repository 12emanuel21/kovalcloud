import { Controller, Get, NotFoundException, Param, UseGuards } from '@nestjs/common';
import { Role } from '@prisma/client';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { TenantGuard } from '../auth/guards/tenant.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { TenantParam } from '../auth/decorators/tenant-param.decorator';
import { KitchenAccess } from '../auth/decorators/kitchen-access.decorator';
import { PrismaService } from '../prisma/prisma.service';
import { FEATURE_LABELS, resolveFeatures, resolvePlanTier } from './plan-features';

/**
 * Módulos habilitados del restaurante: el panel oculta lo que su plan no incluye. Sirve también en Modo
 * Dios (el SUPERADMIN opera el panel de un local sin ser su usuario).
 */
@Controller('restaurants/:id/features')
@UseGuards(JwtAuthGuard, RolesGuard, TenantGuard)
@Roles(Role.OWNER, Role.SUPERADMIN, Role.KITCHEN)
@KitchenAccess()
@TenantParam('id')
export class PlansController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  async features(@Param('id') restaurantId: string) {
    const restaurant = await this.prisma.restaurant.findUnique({ where: { id: restaurantId }, select: { planTier: true, enabledFeatures: true } });
    if (!restaurant) throw new NotFoundException('Restaurante no encontrado');
    return { planTier: resolvePlanTier(restaurant.planTier), features: resolveFeatures(restaurant), labels: FEATURE_LABELS };
  }
}
