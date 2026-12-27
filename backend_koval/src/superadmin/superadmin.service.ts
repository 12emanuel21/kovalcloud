import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { usdCopRate } from '../ai/ai-pricing';
import { businessDayStart } from '../orders/daily-number';
import { localDateOf, localDateTime } from '../reservations/reservation-engine';
import { fetchBaileysSessions, pingDatabase, pingRedis } from '../health/infra-ping';
import { PLAN_DEFAULTS, resolveFeatures, resolvePlanTier, sanitizeFeatureOverrides, type FeatureMap } from '../plans/plan-features';
import { GEMINI_RECENT_HOURS, buildCommandCenter } from './command-center';
import { OrdersGateway } from '../orders/orders.gateway';
import type { UpdatePlanDto } from './dto/update-plan.dto';

const NOT_CANCELLED = { status: { not: 'CANCELLED' as const } };

/** Centro de Mando del SuperAdmin: todo en una sola respuesta (consultas agrupadas en paralelo) */
@Injectable()
export class SuperadminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly gateway: OrdersGateway,
  ) {}

  async commandCenter(now = new Date()) {
    const todayStart = businessDayStart(now);
    const monthStart = localDateTime(`${localDateOf(now).slice(0, 8)}01`, 0, 0);
    const since30 = new Date(now.getTime() - 30 * 86_400_000);
    const recentSince = new Date(now.getTime() - GEMINI_RECENT_HOURS * 3_600_000);

    const [restaurants, ordersToday, ordersMonth, orders30, aiMonth, events, openTickets, database, redis, baileys, newLeadsCount] = await Promise.all([
      this.prisma.restaurant.findMany({
        orderBy: { name: 'asc' },
        select: {
          id: true,
          name: true,
          slug: true,
          planTier: true,
          enabledFeatures: true,
          estimatedDailyOrders: true,
          declaredTableCount: true,
          whatsappPhoneId: true,
          whatsappToken: true,
          whatsappBotNumber: true,
          users: { select: { isActive: true } },
        },
      }),
      this.prisma.order.groupBy({ by: ['restaurantId'], where: { createdAt: { gte: todayStart }, ...NOT_CANCELLED }, _count: { _all: true }, _sum: { total: true } }),
      this.prisma.order.groupBy({ by: ['restaurantId'], where: { createdAt: { gte: monthStart }, ...NOT_CANCELLED }, _count: { _all: true }, _sum: { total: true } }),
      this.prisma.order.groupBy({ by: ['restaurantId'], where: { createdAt: { gte: since30 }, ...NOT_CANCELLED }, _count: { _all: true } }),
      this.prisma.aiUsageLog.groupBy({ by: ['restaurantId'], where: { createdAt: { gte: monthStart } }, _count: { _all: true }, _sum: { estimatedCostUsd: true } }),
      this.prisma.systemHealthEvent.findMany({
        where: { OR: [{ resolvedAt: null }, { lastSeenAt: { gte: recentSince } }] },
        orderBy: { lastSeenAt: 'desc' },
        take: 500,
      }),
      this.prisma.supportTicket.count({ where: { status: { in: ['OPEN', 'IN_PROGRESS'] } } }),
      pingDatabase(this.prisma),
      pingRedis(),
      fetchBaileysSessions(),
      this.countNewLeads(),
    ]);

    const center = buildCommandCenter({
      now,
      monthStart,
      usdCopRate: usdCopRate(),
      // El token de Meta nunca sale de aquí: solo si existe
      restaurants: restaurants.map(({ whatsappToken, ...restaurant }) => ({ ...restaurant, hasMetaToken: Boolean(whatsappToken) })),
      ordersToday,
      ordersMonth,
      orders30,
      aiMonth,
      events,
      database,
      redis,
      baileys,
      openTickets,
    });
    // Interesados de la landing sin atender (bandeja /admin/leads)
    return { ...center, newLeadsCount };
  }

  /** Interesados en estado NEW; si la tabla aún no existe (migración pendiente) no tumba el Centro de Mando */
  private async countNewLeads(): Promise<number> {
    try {
      return await this.prisma.commercialLead.count({ where: { status: 'NEW' } });
    } catch {
      return 0;
    }
  }

  /**
   * Cambia el nivel (PLUS / PRO / CUSTOM) y/o los módulos de un local. Al cambiar de nivel sin enviar
   * módulos, los overrides anteriores se limpian (el local queda con los módulos de su nuevo nivel).
   * Apagar "Stock diario" deja sus productos sin control de unidades (no quedan bloqueados como agotados).
   */
  async updatePlan(restaurantId: string, dto: UpdatePlanDto) {
    const current = await this.prisma.restaurant.findUnique({ where: { id: restaurantId }, select: { id: true, planTier: true, enabledFeatures: true } });
    if (!current) throw new NotFoundException('Restaurante no encontrado');
    const before = resolveFeatures(current);
    const tier = dto.planTier ? resolvePlanTier(dto.planTier) : resolvePlanTier(current.planTier);
    const tierChanged = tier !== resolvePlanTier(current.planTier);

    let overrides: Partial<FeatureMap> = tierChanged && !dto.enabledFeatures ? {} : sanitizeFeatureOverrides(current.enabledFeatures);
    if (dto.enabledFeatures) overrides = { ...overrides, ...sanitizeFeatureOverrides(dto.enabledFeatures) };
    // Solo se guardan las diferencias con el nivel (null = exactamente los del nivel)
    const defaults = PLAN_DEFAULTS[tier];
    const diff = Object.fromEntries(Object.entries(overrides).filter(([feature, value]) => defaults[feature as keyof FeatureMap] !== value));

    const updated = await this.prisma.restaurant.update({
      where: { id: restaurantId },
      data: { planTier: tier, enabledFeatures: Object.keys(diff).length ? (diff as Prisma.InputJsonValue) : Prisma.DbNull },
      select: { id: true, planTier: true, enabledFeatures: true },
    });
    const features = resolveFeatures(updated);
    // Las salas del socket dependen del plan: se cierran las conexiones para que reentren recalculadas
    this.gateway.disconnectRestaurant(restaurantId);
    let stockItemsReleased = 0;
    if (before.stockTracking && !features.stockTracking) {
      ({ count: stockItemsReleased } = await this.prisma.menuItem.updateMany({ where: { restaurantId, trackStock: true }, data: { trackStock: false } }));
    }
    return { id: updated.id, planTier: resolvePlanTier(updated.planTier), featureOverrides: sanitizeFeatureOverrides(updated.enabledFeatures), features, stockItemsReleased };
  }
}
