/**
 * Arnés de integración HTTP (solo pruebas): controladores REALES de restaurante con servicios falsos.
 * Se ejecuta de verdad JwtStrategy.validate (Prisma simulado) + JwtAuthGuard + TenantGuard + FeatureGuard,
 * de modo que req.user.permissions se recalcula desde el "BD" en cada petición. Datos ficticios.
 */
import { Controller, Get, INestApplication, UseGuards } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard } from '@nestjs/throttler';
import { Role } from '@prisma/client';
import request from 'supertest';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { SudoGuard } from '../auth/guards/sudo.guard';
import { SessionAccess } from '../auth/decorators/session-access.decorator';
import { JwtStrategy } from '../auth/strategies/jwt.strategy';
import { resolveTenantFilter } from '../auth/tenant-access';
import { ChatsController } from '../chats/chats.controller';
import { ChatsService } from '../chats/chats.service';
import { MenuItemsController } from '../menu-items/menu-items.controller';
import { MenuItemsService } from '../menu-items/menu-items.service';
import { assertCanSetStatus } from '../orders/order-access';
import { OrdersController } from '../orders/orders.controller';
import { OrdersService } from '../orders/orders.service';
import { PlansController } from '../plans/plans.controller';
import { PrismaService } from '../prisma/prisma.service';
import { ReservationsController, TablesController } from '../reservations/reservations.controller';
import { ReservationsService } from '../reservations/reservations.service';
import { RestaurantsController } from '../restaurants/restaurants.controller';
import { RestaurantsService } from '../restaurants/restaurants.service';
import { UsersController } from '../users/users.controller';
import { UsersService } from '../users/users.service';
import { WhatsappGatewayController } from '../whatsapp-gateway/whatsapp-gateway.controller';

export const REST_A = 'rest-a';
export const REST_B = 'rest-b';
process.env.JWT_SECRET ||= 'secreto-ficticio-solo-para-pruebas-0123456789';

/** Rutas sin marca de política (probe) y de sesión, solo para el módulo de pruebas */
@Controller('probe')
@UseGuards(JwtAuthGuard)
export class ProbeController {
  @Get('sin-marca') sinMarca() { return { ok: true }; }
  @Get('sesion') @SessionAccess() sesion() { return { ok: true }; }
}
/** Estado "en BD" del usuario de prueba y de su restaurante: mutarlo equivale a editar perfil/plan */
export interface World {
  user: { role: Role; restaurantId: string | null; slug: string | null; permissions: string[]; isActive: boolean };
  restaurants: Record<string, { id: string; planTier: string; enabledFeatures: unknown }>;
  calls: jest.Mock;
}

export const newWorld = (permissions: string[], over: Partial<World['user']> = {}, planTier = 'PRO'): World => ({
  user: { role: Role.KITCHEN, restaurantId: REST_A, slug: 'custom', permissions, isActive: true, ...over },
  restaurants: {
    [REST_A]: { id: REST_A, planTier, enabledFeatures: null },
    [REST_B]: { id: REST_B, planTier: 'PRO', enabledFeatures: null },
  },
  calls: jest.fn(),
});

export async function startApp(world: World): Promise<INestApplication> {
  const ok = { canActivate: () => true };
  const prisma = {
    user: {
      findUnique: jest.fn(async () => {
        const u = world.user;
        return {
          id: 'user-1', email: 'caja@ejemplo.test', name: 'Persona Ficticia', role: u.role, restaurantId: u.restaurantId,
          branchId: null, isActive: u.isActive, passwordChangedAt: null, password: 'x', twoFactorSecret: null,
          restaurant: u.restaurantId ? world.restaurants[u.restaurantId] : null,
          roleProfile: u.slug ? { id: 'p1', slug: u.slug, name: 'Perfil', homePath: '/dashboard', permissions: u.permissions } : null,
        };
      }),
    },
    restaurant: { findUnique: jest.fn(async ({ where }: any) => world.restaurants[where.id] ?? null) },
    order: { findUnique: jest.fn(async () => null) },
  };
  const spy = (name: string, impl: (...a: any[]) => unknown = () => ({ ok: true })) =>
    jest.fn((...args: any[]) => { world.calls(name); return impl(...args); });
  const svc = (token: any, methods: Record<string, unknown>) => ({ provide: token, useValue: methods });
  const moduleRef = await Test.createTestingModule({
    imports: [PassportModule],
    controllers: [OrdersController, MenuItemsController, ChatsController, RestaurantsController, UsersController, WhatsappGatewayController,
      TablesController, ReservationsController, PlansController, ProbeController],
    providers: [
      JwtStrategy,
      { provide: PrismaService, useValue: prisma },
      svc(OrdersService, {
        findAll: spy('orders.findAll', (user, rid) => { resolveTenantFilter(user, rid); return []; }),
        updateOrderStatus: spy('orders.status', (id, status, user) => { assertCanSetStatus(user, status); return { id, status }; }),
        update: spy('orders.update', (id) => ({ id })),
        confirmManualPayment: spy('orders.confirm', (id) => ({ id })),
        exportExcel: spy('orders.export', () => ({ buffer: Buffer.from('x'), filename: 'r.xlsx' })),
        salesMetrics: spy('orders.metrics', (user, rid) => { resolveTenantFilter(user, rid); return { totals: 0 }; }),
      }),
      svc(MenuItemsService, { create: spy('menu.create'), toggleAvailability: spy('menu.toggle'), updateStock: spy('menu.stock') }),
      svc(ChatsService, { listConversations: spy('chats.list', () => []) }),
      svc(RestaurantsService, { update: spy('restaurants.update') }),
      svc(UsersService, { listEmployees: spy('users.list', () => []) }),
      svc(ReservationsService, { listTables: spy('tables.list', () => []), listReservations: spy('reservations.list', () => []) }),
    ],
  })
    .overrideGuard(ThrottlerGuard).useValue(ok)
    .overrideGuard(SudoGuard).useValue(ok)
    .compile();
  const app = moduleRef.createNestApplication();
  await app.init();
  return app;
}

/** Token firmado como el login (el contenido no manda: los permisos salen del "BD" en cada petición) */
export const tokenFor = (role: Role = Role.KITCHEN, restaurantId: string | null = REST_A) =>
  new JwtService({ secret: process.env.JWT_SECRET }).sign({ sub: 'user-1', email: 'caja@ejemplo.test', role, restaurantId }, { expiresIn: '1h' });

describe('http-harness', () => {
  it('arranca los controladores reales y rechaza peticiones sin token', async () => {
    const app = await startApp(newWorld([]));
    await request(app.getHttpServer()).get('/orders').expect(401);
    await app.close();
  });
});
