import { CanActivate, ExecutionContext, ForbiddenException, Injectable, SetMetadata } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PrismaService } from '../prisma/prisma.service';
import { featureDisabledMessage, hasFeature, type Feature } from './plan-features';

export const REQUIRED_FEATURE_KEY = 'requiredFeature';

/** De dónde sale el restaurante: la ruta (`:id` / `:slug` / `?restaurantId`) o el pedido `:id` */
export type FeatureSource = 'restaurant' | 'order';

/** El endpoint pertenece a un módulo del plan (si el local no lo tiene: 403) */
export const RequiresFeature = (feature: Feature, source: FeatureSource = 'restaurant') =>
  SetMetadata(REQUIRED_FEATURE_KEY, { feature, source });

/**
 * Guard de planes: identifica el restaurante y rechaza con 403 si su plan no incluye el módulo. Va
 * después de los guards de acceso (el acceso al restaurante ya está validado). Sin restaurante
 * en la ruta usa el del JWT; sin ninguno solo deja pasar al SUPERADMIN (los demás: 403). Pedido o
 * restaurante inexistente: no decide, lo resuelve el servicio (404).
 */
@Injectable()
export class FeatureGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const required = this.reflector.getAllAndOverride<{ feature: Feature; source: FeatureSource } | undefined>(REQUIRED_FEATURE_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!required) return true;
    const request = context.switchToHttp().getRequest() ?? {};
    const params: Record<string, string | undefined> = request.params ?? {};
    const query: Record<string, unknown> = request.query ?? {};

    let where: { id: string } | { slug: string } | null = null;
    if (required.source === 'order') {
      if (!params.id) return true;
      const order = await this.prisma.order.findUnique({ where: { id: params.id }, select: { restaurantId: true } });
      if (!order) return true;
      where = { id: order.restaurantId };
    } else if (params.id) where = { id: params.id };
    else if (params.slug) where = { slug: params.slug };
    else if (typeof query.restaurantId === 'string' && query.restaurantId) where = { id: query.restaurantId };
    if (!where) {
      // Sin restaurante en la ruta: se usa el del JWT; un usuario no SUPERADMIN sin restaurante no pasa el gate
      const userRestaurantId = request.user?.restaurantId;
      if (typeof userRestaurantId === 'string' && userRestaurantId) where = { id: userRestaurantId };
      else if (request.user?.role === 'SUPERADMIN') return true;
      else throw new ForbiddenException(featureDisabledMessage(required.feature));
    }

    const restaurant = await this.prisma.restaurant.findUnique({ where, select: { planTier: true, enabledFeatures: true } });
    if (!restaurant) return true;
    if (!hasFeature(restaurant, required.feature)) throw new ForbiddenException(featureDisabledMessage(required.feature));
    return true;
  }
}
