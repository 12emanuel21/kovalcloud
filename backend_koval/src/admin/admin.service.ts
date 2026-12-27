import { BadRequestException, ConflictException, Injectable, InternalServerErrorException, NotFoundException } from '@nestjs/common';
import { Prisma, Role } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { PrismaService } from '../prisma/prisma.service';
import { sanitizeRestaurant } from '../restaurants/sanitize-restaurant';
import { CreateTenantDto } from './dto/create-tenant.dto';
import { UpdateOwnerDto } from './dto/update-owner.dto';
import { OrdersGateway } from '../orders/orders.gateway';
import { TwoFactorAuthService, type SudoCredentials } from '../auth/two-factor-auth.service';
import { defaultProfileIdForRole } from '../permissions/system-profiles';
import { buildAiUsageReport, type AiUsageReport } from './ai-usage-report';
import { usdCopRate } from '../ai/ai-pricing';
import { localDateOf, localDateTime } from '../reservations/reservation-engine';
import type { UpdateRestaurantProfileDto } from './dto/update-restaurant-profile.dto';

const BCRYPT_ROUNDS = 10;
/** Plan por defecto para los restaurantes creados desde el panel (creado por el seed) */
const DEFAULT_PLAN_ID = 'plan-cloud-base';

const userSelect = { id: true, email: true, name: true, role: true, createdAt: true } as const;

/** Campo único violado -> mensaje para el SuperAdmin */
const UNIQUE_MESSAGES: Record<string, string> = {
  slug: 'El slug ya está en uso por otro restaurante',
  subdomain: 'El subdominio ya está en uso por otro restaurante',
  email: 'El email del dueño ya está registrado',
};

@Injectable()
export class AdminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ordersGateway: OrdersGateway,
    private readonly twoFactorAuth: TwoFactorAuthService,
  ) {}

  /**
   * Consumo de IA (Gemini) por restaurante: mes en curso (hora del local) y últimos 30 días, con tokens,
   * costo estimado en USD y COP (TRM de AI_USD_COP_RATE), costo por pedido y proyección mensual.
   */
  async aiUsageReport(now = new Date()): Promise<AiUsageReport> {
    const monthStart = localDateTime(`${localDateOf(now).slice(0, 8)}01`, 0, 0);
    const since30 = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
    const usageSum = { promptTokens: true, completionTokens: true, totalTokens: true, estimatedCostUsd: true } as const;
    const [restaurants, month, last30, orders30, tables] = await Promise.all([
      this.prisma.restaurant.findMany({
        select: { id: true, name: true, slug: true, estimatedDailyOrders: true, declaredTableCount: true },
        orderBy: { name: 'asc' },
      }),
      this.prisma.aiUsageLog.groupBy({ by: ['restaurantId'], where: { createdAt: { gte: monthStart } }, _count: { _all: true }, _sum: usageSum }),
      this.prisma.aiUsageLog.groupBy({ by: ['restaurantId'], where: { createdAt: { gte: since30 } }, _count: { _all: true }, _sum: usageSum }),
      this.prisma.order.groupBy({
        by: ['restaurantId'],
        where: { createdAt: { gte: since30 }, status: { not: 'CANCELLED' } },
        _count: { _all: true },
      }),
      this.prisma.restaurantTable.groupBy({ by: ['restaurantId'], where: { isActive: true }, _count: { _all: true } }),
    ]);
    return buildAiUsageReport({ now, monthStart, usdCopRate: usdCopRate(), restaurants, month, last30, orders30, tables });
  }

  /** Perfil comercial del local (pedidos diarios estimados y mesas declaradas) */
  async updateRestaurantProfile(restaurantId: string, dto: UpdateRestaurantProfileDto) {
    const exists = await this.prisma.restaurant.findUnique({ where: { id: restaurantId }, select: { id: true } });
    if (!exists) throw new NotFoundException('Restaurante no encontrado');
    return this.prisma.restaurant.update({
      where: { id: restaurantId },
      data: { estimatedDailyOrders: dto.estimatedDailyOrders, declaredTableCount: dto.declaredTableCount },
      select: { id: true, estimatedDailyOrders: true, declaredTableCount: true },
    });
  }

  /** Todos los tickets de soporte de la plataforma con su restaurante, del más reciente al más antiguo */
  findAllTickets() {
    return this.prisma.supportTicket.findMany({
      orderBy: { createdAt: 'desc' },
      include: { restaurant: { select: { id: true, name: true, slug: true } } },
    });
  }

  /** Todos los restaurantes con sus usuarios (y el dueño destacado), sin credenciales de Meta */
  async findAllRestaurants() {
    const restaurants = await this.prisma.restaurant.findMany({
      orderBy: { createdAt: 'desc' },
      include: {
        users: { select: userSelect, orderBy: { createdAt: 'asc' } },
        plan: { select: { id: true, name: true } },
      },
    });
    return restaurants.map((restaurant) =>
      sanitizeRestaurant({
        ...restaurant,
        owner: restaurant.users.find((u) => u.role === Role.OWNER) ?? null,
      }),
    );
  }

  /**
   * Edita el dueño (OWNER más antiguo) de un restaurante: nombre, email y/o una contraseña nueva.
   * Forzar la contraseña cierra sus sesiones abiertas. Con 2FA activo en el SUPERADMIN exige Sudo Mode.
   */
  async updateOwner(restaurantId: string, dto: UpdateOwnerDto, sudo: SudoCredentials) {
    const changes = {
      ...(dto.name !== undefined && { name: dto.name }),
      ...(dto.email !== undefined && { email: dto.email }),
    };
    if (!Object.keys(changes).length && !dto.password) {
      throw new BadRequestException('Indica el nombre, el email o la nueva contraseña del dueño');
    }
    if (sudo.user.isTwoFactorEnabled) await this.twoFactorAuth.assertSudo(sudo);

    const owner = await this.prisma.user.findFirst({
      where: { restaurantId, role: Role.OWNER },
      orderBy: { createdAt: 'asc' },
      select: { id: true },
    });
    if (!owner) throw new NotFoundException('Este restaurante no tiene un dueño asignado');

    try {
      const updated = await this.prisma.user.update({
        where: { id: owner.id },
        data: {
          ...changes,
          ...(dto.password && { password: await bcrypt.hash(dto.password, BCRYPT_ROUNDS), passwordChangedAt: new Date() }),
        },
        select: userSelect,
      });
      if (dto.password) this.ordersGateway.disconnectUser(owner.id, 'Tu contraseña cambió: inicia sesión de nuevo');
      return updated;
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException(UNIQUE_MESSAGES.email);
      }
      throw error;
    }
  }

  /** Crea restaurante + dueño (OWNER) de forma atómica: o se crean ambos o ninguno */
  async createRestaurant(dto: CreateTenantDto) {
    const hashedPassword = await bcrypt.hash(dto.ownerPassword, BCRYPT_ROUNDS);

    try {
      return await this.prisma.$transaction(async (tx) => {
        const plan =
          (await tx.plan.findUnique({ where: { id: DEFAULT_PLAN_ID } })) ?? (await tx.plan.findFirst());
        if (!plan) {
          throw new InternalServerErrorException('No hay ningún plan creado (ejecuta el seed)');
        }

        const restaurant = await tx.restaurant.create({
          data: {
            name: dto.restaurantName,
            slug: dto.slug,
            subdomain: dto.slug,
            planId: plan.id,
          },
        });

        const owner = await tx.user.create({
          data: {
            name: dto.ownerName,
            email: dto.ownerEmail,
            password: hashedPassword,
            role: Role.OWNER,
            roleProfileId: defaultProfileIdForRole(Role.OWNER),
            restaurantId: restaurant.id,
          },
          select: userSelect,
        });

        return sanitizeRestaurant({ ...restaurant, users: [owner], owner, plan: { id: plan.id, name: plan.name } });
      });
    } catch (error) {
      // Las restricciones únicas de la BD son la fuente de verdad (sin carreras entre comprobar e insertar)
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        const fields = ([] as string[]).concat((error.meta?.target as string[] | string) ?? []);
        const field = fields.find((f) => UNIQUE_MESSAGES[f]);
        throw new ConflictException(field ? UNIQUE_MESSAGES[field] : 'Ya existe un registro con esos datos');
      }
      throw error;
    }
  }
}
