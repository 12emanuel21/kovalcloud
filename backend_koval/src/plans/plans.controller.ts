import { Controller, Get, NotFoundException, Param, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { TenantGuard } from '../auth/guards/tenant.guard';
import { TenantParam } from '../auth/decorators/tenant-param.decorator';
import { SessionAccess } from '../auth/decorators/session-access.decorator';
import { PrismaService } from '../prisma/prisma.service';
import { FEATURE_LABELS, resolveFeatures, resolvePlanTier } from './plan-features';

/**
 * Módulos habilitados del restaurante: el panel oculta lo que su plan no incluye. Sirve también en Modo
 * Dios (el SUPERADMIN opera el panel de un local sin ser su usuario).
 */
@Controller('restaurants/:id/features')
// Acceso de sesión: solo expone qué módulos tiene el plan del propio restaurante (TenantGuard), sin datos del negocio.
// Todo el panel lo necesita para ocultar módulos, sea cual sea el perfil.
@UseGuards(JwtAuthGuard, TenantGuard)
@SessionAccess()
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
