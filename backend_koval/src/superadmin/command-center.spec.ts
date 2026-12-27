import { ExecutionContext, ForbiddenException, NotFoundException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Prisma, Role } from '@prisma/client';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { RolesGuard } from '../auth/guards/roles.guard';
import { SuperadminController } from './superadmin.controller';
import { SuperadminService } from './superadmin.service';
import { buildCommandCenter, whatsappStatusOf, type CommandCenterRestaurant, type RadarEvent } from './command-center';
import { UpdatePlanDto } from './dto/update-plan.dto';
import { fetchBaileysSessions, pingDatabase, pingRedis } from '../health/infra-ping';

jest.mock('../health/infra-ping', () => ({
  pingDatabase: jest.fn(),
  pingRedis: jest.fn(),
  fetchBaileysSessions: jest.fn(),
}));

const NOW = new Date('2026-11-29T20:00:00Z');
const MONTH_START = new Date('2026-11-01T05:00:00Z');
const restaurant = (id: string, extra: Partial<CommandCenterRestaurant> = {}): CommandCenterRestaurant => ({
  id,
  name: id.toUpperCase(),
  slug: id,
  planTier: 'PRO',
  enabledFeatures: null,
  estimatedDailyOrders: null,
  declaredTableCount: null,
  whatsappPhoneId: null,
  hasMetaToken: false,
  whatsappBotNumber: '573001112233',
  users: [{ isActive: true }],
  ...extra,
});
const event = (extra: Partial<RadarEvent>): RadarEvent => ({
  id: 'e',
  restaurantId: null,
  service: 'GEMINI',
  severity: 'CRITICAL',
  code: '429_QUOTA',
  message: '[gemini-2.5-flash] quota',
  lastSeenAt: new Date(NOW.getTime() - 12 * 60_000),
  createdAt: new Date(NOW.getTime() - 40 * 60_000),
  resolvedAt: null,
  ...extra,
});
const ok = { ok: true, latencyMs: 3 };

describe('Centro de Mando del SuperAdmin', () => {
  describe('estado de WhatsApp por local', () => {
    const live = (entries: Array<[string, string]>, isOk = true) => ({ ok: isOk, sessions: new Map(entries) });

    it('Baileys: manda la sesión viva; sin sesión, la alerta abierta; una línea vinculada sin sesión cuenta como caída', () => {
      const r = restaurant('r1');
      expect(whatsappStatusOf(r, [], live([['r1', 'CONNECTED']])).state).toBe('CONNECTED');
      // Sesión viva conectada pesa más que una alerta vieja
      const down = event({ restaurantId: 'r1', service: 'BAILEYS', code: 'SESSION_DISCONNECTED' });
      expect(whatsappStatusOf(r, [down], live([['r1', 'CONNECTED']])).state).toBe('CONNECTED');
      expect(whatsappStatusOf(r, [down], live([]))).toMatchObject({ channel: 'BAILEYS', state: 'DISCONNECTED', code: 'SESSION_DISCONNECTED', since: down.createdAt });
      expect(whatsappStatusOf(r, [event({ restaurantId: 'r1', service: 'BAILEYS', code: 'QR_REQUIRED', severity: 'WARNING' })], live([])).state).toBe('QR_REQUIRED');
      expect(whatsappStatusOf(r, [], live([['r1', 'QR_READY']])).state).toBe('QR_REQUIRED');
      expect(whatsappStatusOf(r, [], live([])).state).toBe('DISCONNECTED');
      // Nunca vinculada: no es una caída
      expect(whatsappStatusOf(restaurant('r2', { whatsappBotNumber: null }), [], live([])).state).toBe('NOT_LINKED');
      // Servicio de Baileys sin respuesta: estado desconocido (lo avisa la tarjeta de infraestructura)
      expect(whatsappStatusOf(r, [], live([], false)).state).toBe('UNKNOWN');
    });

    it('Meta: conectada salvo error abierto (token = rojo, límite = aviso)', () => {
      const meta = restaurant('r3', { whatsappPhoneId: 'pid', hasMetaToken: true });
      expect(whatsappStatusOf(meta, [], live([]))).toMatchObject({ channel: 'META', state: 'CONNECTED' });
      expect(whatsappStatusOf(meta, [event({ restaurantId: 'r3', service: 'META_WHATSAPP', code: 'TOKEN_EXPIRED' })], live([])).state).toBe('ERROR');
      expect(whatsappStatusOf(meta, [event({ restaurantId: 'r3', service: 'META_WHATSAPP', code: 'RATE_LIMIT', severity: 'WARNING' })], live([])).state).toBe('WARNING');
    });
  });

  describe('respuesta consolidada', () => {
    const input = () => ({
      now: NOW,
      monthStart: MONTH_START,
      usdCopRate: 4000,
      restaurants: [
        restaurant('betania', { estimatedDailyOrders: 40, declaredTableCount: 12 }),
        restaurant('arepas', { planTier: 'PLUS', enabledFeatures: { reservations: true } }),
        restaurant('meta', { whatsappPhoneId: 'pid', hasMetaToken: true, users: [{ isActive: false }] }),
        restaurant('nuevo', { whatsappBotNumber: null }),
      ],
      ordersToday: [
        { restaurantId: 'betania', _count: { _all: 12 }, _sum: { total: 300000 } },
        { restaurantId: 'arepas', _count: { _all: 3 }, _sum: { total: 45000 } },
      ],
      ordersMonth: [
        { restaurantId: 'betania', _count: { _all: 900 }, _sum: { total: 22_500_000 } },
        { restaurantId: 'arepas', _count: { _all: 60 }, _sum: { total: 900_000 } },
      ],
      orders30: [{ restaurantId: 'betania', _count: { _all: 960 } }],
      aiMonth: [{ restaurantId: 'betania', _count: { _all: 2000 }, _sum: { estimatedCostUsd: 1.2 } }, { restaurantId: null, _count: { _all: 5 }, _sum: { estimatedCostUsd: 0.06 } }],
      events: [
        event({}),
        event({ id: 'b', restaurantId: 'arepas', service: 'BAILEYS', code: 'SESSION_DISCONNECTED', createdAt: new Date(NOW.getTime() - 90 * 60_000) }),
      ],
      database: ok,
      redis: { ...ok, configured: true },
      baileys: { ok: true, latencyMs: 5, sessions: new Map([['betania', 'CONNECTED']]) },
      openTickets: 2,
    });

    it('resumen global: locales activos/suspendidos, pedidos y ventas de hoy y del mes, IA del mes y proyección', () => {
      const cc = buildCommandCenter(input());
      expect(cc.summary).toEqual({
        restaurants: { total: 4, active: 3, suspended: 1 },
        ordersToday: 15,
        ordersMonth: 960,
        salesToday: 345000,
        salesMonth: 23_400_000,
        aiCostMonth: { usd: 1.26, cop: 5040 },
        // 1,26 USD en ~28,6 días -> 30 días de noviembre
        aiProjectionMonth: expect.objectContaining({ usd: expect.closeTo(1.26 / ((NOW.getTime() - MONTH_START.getTime()) / 86_400_000) * 30, 3) }),
      });
    });

    it('radar: Gemini en alerta con hace cuántos minutos, infraestructura, sesiones X/Y y locales caídos', () => {
      const { radar } = buildCommandCenter(input());
      expect(radar.gemini).toEqual({
        status: 'ALERT',
        openAlerts: 1,
        lastError: { code: '429_QUOTA', message: '[gemini-2.5-flash] quota', at: expect.any(Date), minutesAgo: 12, resolved: false },
      });
      expect(radar.infrastructure.database.ok).toBe(true);
      expect(radar.infrastructure.redis).toMatchObject({ ok: true, configured: true });
      expect(radar.infrastructure.baileysService).toMatchObject({ ok: true, sessions: 1 });
      // betania (Baileys viva) + meta (Meta sin errores) de 3 vinculadas (nuevo nunca se vinculó)
      expect(radar.whatsapp).toMatchObject({ connected: 2, total: 3 });
      expect(radar.whatsapp.failing).toEqual([
        expect.objectContaining({ restaurantId: 'arepas', channel: 'BAILEYS', state: 'DISCONNECTED', code: 'SESSION_DISCONNECTED', minutesDown: 90 }),
      ]);
      expect(radar.supportTickets).toEqual({ open: 2 });
    });

    it('Gemini resuelto hace poco = aviso; sin eventos = sano', () => {
      const recent = buildCommandCenter({ ...input(), events: [event({ resolvedAt: new Date(NOW.getTime() - 5 * 60_000) })] });
      expect(recent.radar.gemini).toMatchObject({ status: 'RECENT', openAlerts: 0, lastError: { resolved: true } });
      expect(buildCommandCenter({ ...input(), events: [] }).radar.gemini).toEqual({ status: 'OK', openAlerts: 0, lastError: null });
    });

    it('tabla maestra: plan, módulos efectivos, conexión, pedidos hoy, promedio real/día vs. estimado, mesas y costo IA', () => {
      const rows = buildCommandCenter(input()).restaurants;
      expect(rows.find((r) => r.id === 'betania')).toMatchObject({
        planTier: 'PRO',
        whatsapp: { channel: 'BAILEYS', state: 'CONNECTED' },
        ordersToday: 12,
        avgDailyOrders30: 32,
        estimatedDailyOrders: 40,
        declaredTableCount: 12,
        aiCostMonthUsd: 1.2,
        aiCostMonthCop: 4800,
        hasIssues: false,
      });
      const arepas = rows.find((r) => r.id === 'arepas')!;
      expect(arepas.planTier).toBe('PLUS');
      expect(arepas.features).toMatchObject({ reservations: true, multiBranch: false, promotions: true });
      expect(arepas.featureOverrides).toEqual({ reservations: true });
      expect(arepas.hasIssues).toBe(true);
      expect(rows.find((r) => r.id === 'meta')).toMatchObject({ suspended: true, whatsapp: { channel: 'META', state: 'CONNECTED' } });
    });
  });

  describe('GET /superadmin/command-center', () => {
    it('solo el SUPERADMIN (todo el controlador)', () => {
      const reflector = new Reflector();
      const guard = new RolesGuard(reflector);
      const ctx = (role: Role) =>
        ({
          getHandler: () => SuperadminController.prototype.commandCenter,
          getClass: () => SuperadminController,
          switchToHttp: () => ({ getRequest: () => ({ user: { role, restaurantId: 'r1' } }) }),
        }) as unknown as ExecutionContext;
      expect(guard.canActivate(ctx(Role.SUPERADMIN))).toBe(true);
      for (const role of [Role.OWNER, Role.KITCHEN]) expect(() => guard.canActivate(ctx(role))).toThrow(ForbiddenException);
      expect(reflector.get('roles', SuperadminController)).toEqual([Role.SUPERADMIN]);
    });

    it('arma la respuesta con consultas agrupadas y pings en vivo (sin exponer el token de Meta)', async () => {
      (pingDatabase as jest.Mock).mockResolvedValue(ok);
      (pingRedis as jest.Mock).mockResolvedValue({ configured: true, ok: false, latencyMs: null, error: 'ECONNREFUSED' });
      (fetchBaileysSessions as jest.Mock).mockResolvedValue({ ok: true, latencyMs: 4, sessions: new Map([['r1', 'CONNECTED']]) });
      const prisma: any = {
        restaurant: {
          findMany: jest.fn().mockResolvedValue([
            { id: 'r1', name: 'Betania', slug: 'betania', planTier: 'PRO', enabledFeatures: null, estimatedDailyOrders: 30, declaredTableCount: 8, whatsappPhoneId: null, whatsappToken: null, whatsappBotNumber: '57300', users: [{ isActive: true }] },
            { id: 'r2', name: 'Meta', slug: 'meta', planTier: 'PLUS', enabledFeatures: null, estimatedDailyOrders: null, declaredTableCount: null, whatsappPhoneId: 'pid', whatsappToken: 'EAAB-SECRETO', whatsappBotNumber: null, users: [] },
          ]),
        },
        order: { groupBy: jest.fn().mockResolvedValue([{ restaurantId: 'r1', _count: { _all: 4 }, _sum: { total: 80000 } }]) },
        aiUsageLog: { groupBy: jest.fn().mockResolvedValue([]) },
        systemHealthEvent: { findMany: jest.fn().mockResolvedValue([]) },
        supportTicket: { count: jest.fn().mockResolvedValue(1) },
      };
      const cc = await new SuperadminService(prisma, { refreshRestaurantRooms: jest.fn() } as never).commandCenter(NOW);
      expect(prisma.order.groupBy).toHaveBeenCalledTimes(3);
      expect(prisma.order.groupBy.mock.calls[0][0].where.status).toEqual({ not: 'CANCELLED' });
      expect(prisma.supportTicket.count).toHaveBeenCalledWith({ where: { status: { in: ['OPEN', 'IN_PROGRESS'] } } });
      expect(prisma.systemHealthEvent.findMany.mock.calls[0][0].where.OR[0]).toEqual({ resolvedAt: null });
      expect(cc.radar.infrastructure.redis).toMatchObject({ ok: false, error: 'ECONNREFUSED' });
      expect(cc.restaurants.map((r) => [r.id, r.whatsapp.channel, r.whatsapp.state])).toEqual([
        ['r1', 'BAILEYS', 'CONNECTED'],
        ['r2', 'META', 'CONNECTED'],
      ]);
      expect(JSON.stringify(cc)).not.toContain('EAAB-SECRETO');
    });
  });

  describe('PATCH /superadmin/restaurants/:id/plan', () => {
    const build = (current: Record<string, unknown> | null) => {
      const prisma: any = {
        restaurant: {
          findUnique: jest.fn().mockResolvedValue(current),
          update: jest.fn().mockImplementation(({ data }: any) => Promise.resolve({ id: 'r1', ...data })),
        },
        menuItem: { updateMany: jest.fn().mockResolvedValue({ count: 3 }) },
      };
      return { prisma, service: new SuperadminService(prisma, { refreshRestaurantRooms: jest.fn() } as never) };
    };

    it('cambiar a PLUS limpia los overrides; los módulos sueltos solo guardan la diferencia con el nivel', async () => {
      const { prisma, service } = build({ id: 'r1', planTier: 'PRO', enabledFeatures: { reservations: false } });
      const plus = await service.updatePlan('r1', { planTier: 'PLUS' });
      expect(prisma.restaurant.update.mock.calls[0][0].data.planTier).toBe('PLUS');
      expect(plus.featureOverrides).toEqual({});
      expect(plus.features).toMatchObject({ reservations: false, stockTracking: false, promotions: true });

      const custom = build({ id: 'r1', planTier: 'PLUS', enabledFeatures: null });
      const result = await custom.service.updatePlan('r1', { enabledFeatures: { reservations: true, promotions: true, inventado: true } as any });
      // promotions ya viene en PLUS: no se guarda; reservations sí (override)
      expect(custom.prisma.restaurant.update.mock.calls[0][0].data.enabledFeatures).toEqual({ reservations: true });
      expect(result.features.reservations).toBe(true);
    });

    it('apagar Stock diario deja los productos sin control de unidades (nunca bloqueados como agotados)', async () => {
      const { prisma, service } = build({ id: 'r1', planTier: 'PRO', enabledFeatures: null });
      const result = await service.updatePlan('r1', { enabledFeatures: { stockTracking: false } });
      expect(prisma.menuItem.updateMany).toHaveBeenCalledWith({ where: { restaurantId: 'r1', trackStock: true }, data: { trackStock: false } });
      expect(result.stockItemsReleased).toBe(3);

      const again = build({ id: 'r1', planTier: 'PRO', enabledFeatures: { stockTracking: false } });
      await again.service.updatePlan('r1', { enabledFeatures: { reservations: false } });
      expect(again.prisma.menuItem.updateMany).not.toHaveBeenCalled();
    });

    it('volver a PRO sin overrides guarda null (todo habilitado); restaurante inexistente: 404; DTO valida el nivel', async () => {
      const { prisma, service } = build({ id: 'r1', planTier: 'PLUS', enabledFeatures: { reservations: true } });
      await service.updatePlan('r1', { planTier: 'PRO' });
      expect(prisma.restaurant.update.mock.calls[0][0].data.enabledFeatures).toBe(Prisma.DbNull);
      await expect(build(null).service.updatePlan('r1', { planTier: 'PRO' })).rejects.toBeInstanceOf(NotFoundException);
      const errors = (body: Record<string, unknown>) => validateSync(plainToInstance(UpdatePlanDto, body)).map((e) => e.property);
      expect(errors({ planTier: 'PLUS', enabledFeatures: { reservations: false } })).toEqual([]);
      expect(errors({ planTier: 'GOLD' })).toEqual(['planTier']);
      expect(errors({ enabledFeatures: 'todo' })).toEqual(['enabledFeatures']);
    });
  });
});
