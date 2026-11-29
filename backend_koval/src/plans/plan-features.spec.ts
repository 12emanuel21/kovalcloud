import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Test, TestingModule } from '@nestjs/testing';
import { FEATURES, PLAN_DEFAULTS, featureDisabledMessage, hasFeature, resolveFeatures, resolvePlanTier, sanitizeFeatureOverrides } from './plan-features';
import { FeatureGuard } from './feature.guard';
import { PlansController } from './plans.controller';
import { AuthController } from '../auth/auth.controller';
import { ReservationsController, PublicReservationsController, TablesController } from '../reservations/reservations.controller';
import { PromotionsController } from '../promotions/promotions.controller';
import { FeedbackController } from '../feedback/feedback.controller';
import { OrdersController } from '../orders/orders.controller';
import { MetaWhatsAppService } from '../meta-whatsapp/meta-whatsapp.service';
import { PrismaService } from '../prisma/prisma.service';
import { AiService } from '../ai/ai.service';
import { OrdersGateway } from '../orders/orders.gateway';
import { CustomersService } from '../customers/customers.service';
import { RESERVATIONS_DISABLED_REPLY } from '../reservations/bot-reservations';
import { REQUIRED_FEATURE_KEY } from './feature.guard';

describe('Planes PLUS / PRO / CUSTOM y módulos por restaurante', () => {
  describe('resolución efectiva', () => {
    it('PRO (y los locales existentes sin dato) tienen todo habilitado', () => {
      const all = Object.fromEntries(FEATURES.map((f) => [f, true]));
      expect(resolveFeatures({ planTier: 'PRO', enabledFeatures: null })).toEqual(all);
      expect(resolveFeatures({})).toEqual(all);
      expect(resolveFeatures(null)).toEqual(all);
      // Un valor raro nunca oculta nada
      expect(resolvePlanTier('GOLD')).toBe('PRO');
      expect(resolveFeatures({ planTier: 'GOLD' })).toEqual(all);
    });

    it('PLUS: lo esencial; los overrides encienden o apagan módulos puntuales', () => {
      expect(resolveFeatures({ planTier: 'PLUS' })).toEqual(PLAN_DEFAULTS.PLUS);
      expect(PLAN_DEFAULTS.PLUS).toMatchObject({ reservations: false, stockTracking: false, multiBranch: false, promotions: true, pdfTickets: true });
      expect(resolveFeatures({ planTier: 'PLUS', enabledFeatures: { reservations: true } }).reservations).toBe(true);
      expect(resolveFeatures({ planTier: 'PRO', enabledFeatures: { reservations: false } })).toMatchObject({ reservations: false, promotions: true });
      // CUSTOM parte de todo habilitado
      expect(resolveFeatures({ planTier: 'CUSTOM', enabledFeatures: { analytics: false } })).toMatchObject({ analytics: false, reservations: true });
      expect(hasFeature({ planTier: 'PLUS' }, 'stockTracking')).toBe(false);
    });

    it('overrides: solo módulos conocidos con booleanos', () => {
      expect(sanitizeFeatureOverrides({ reservations: false, inventado: true, promotions: 'si', analytics: true })).toEqual({ reservations: false, analytics: true });
      expect(sanitizeFeatureOverrides(['reservations'])).toEqual({});
      expect(sanitizeFeatureOverrides('x')).toEqual({});
    });
  });

  describe('guard de planes', () => {
    const guardFor = (row: Record<string, unknown> | null, order: { restaurantId: string } | null = null) => {
      const prisma: any = {
        restaurant: { findUnique: jest.fn().mockResolvedValue(row) },
        order: { findUnique: jest.fn().mockResolvedValue(order) },
      };
      return { prisma, guard: new FeatureGuard(new Reflector(), prisma) };
    };
    const ctx = (handler: unknown, cls: unknown, params: Record<string, string>, query: Record<string, string> = {}) =>
      ({ getHandler: () => handler, getClass: () => cls, switchToHttp: () => ({ getRequest: () => ({ params, query }) }) }) as unknown as ExecutionContext;

    it('módulo apagado: 403 con mensaje claro; encendido o PRO: pasa', async () => {
      const off = guardFor({ planTier: 'PLUS', enabledFeatures: null });
      await expect(off.guard.canActivate(ctx(ReservationsController.prototype.list, ReservationsController, { id: 'r1' }))).rejects.toThrow(
        new ForbiddenException(featureDisabledMessage('reservations')),
      );
      expect(off.prisma.restaurant.findUnique).toHaveBeenCalledWith({ where: { id: 'r1' }, select: { planTier: true, enabledFeatures: true } });
      await expect(guardFor({ planTier: 'PRO' }).guard.canActivate(ctx(ReservationsController.prototype.list, ReservationsController, { id: 'r1' }))).resolves.toBe(true);
      await expect(
        guardFor({ planTier: 'PLUS', enabledFeatures: { reservations: true } }).guard.canActivate(ctx(TablesController.prototype.list, TablesController, { id: 'r1' })),
      ).resolves.toBe(true);
    });

    it('identifica el local por :slug (público), ?restaurantId (métricas) o el pedido (comprobantes)', async () => {
      const bySlug = guardFor({ planTier: 'PLUS' });
      await expect(bySlug.guard.canActivate(ctx(PublicReservationsController.prototype.create, PublicReservationsController, { slug: 'betania' }))).rejects.toBeInstanceOf(
        ForbiddenException,
      );
      expect(bySlug.prisma.restaurant.findUnique.mock.calls[0][0].where).toEqual({ slug: 'betania' });

      const metrics = guardFor({ planTier: 'PLUS' });
      await expect(metrics.guard.canActivate(ctx(OrdersController.prototype.salesMetrics, OrdersController, {}, { restaurantId: 'r1' }))).rejects.toBeInstanceOf(
        ForbiddenException,
      );

      const receipt = guardFor({ planTier: 'CUSTOM', enabledFeatures: { pdfTickets: false } }, { restaurantId: 'r9' });
      await expect(receipt.guard.canActivate(ctx(OrdersController.prototype.receiptPdf, OrdersController, { id: 'order-1' }))).rejects.toBeInstanceOf(ForbiddenException);
      expect(receipt.prisma.order.findUnique).toHaveBeenCalledWith({ where: { id: 'order-1' }, select: { restaurantId: true } });
      expect(receipt.prisma.restaurant.findUnique.mock.calls[0][0].where).toEqual({ id: 'r9' });
    });

    it('rutas sin módulo o sin restaurante identificable no se bloquean', async () => {
      const { guard, prisma } = guardFor({ planTier: 'PLUS' });
      await expect(guard.canActivate(ctx(OrdersController.prototype.deliveryFeeOptions, OrdersController, {}))).resolves.toBe(true);
      expect(prisma.restaurant.findUnique).not.toHaveBeenCalled();
      await expect(guardFor(null).guard.canActivate(ctx(PromotionsController.prototype.list, PromotionsController, { id: 'x' }))).resolves.toBe(true);
    });

    it('cada módulo protege sus endpoints', () => {
      const reflector = new Reflector();
      const feature = (cls: any, handler?: any) => reflector.getAllAndOverride(REQUIRED_FEATURE_KEY, [handler ?? (() => undefined), cls])?.feature;
      expect(feature(TablesController)).toBe('reservations');
      expect(feature(ReservationsController)).toBe('reservations');
      expect(feature(PublicReservationsController)).toBe('reservations');
      expect(feature(PromotionsController)).toBe('promotions');
      expect(feature(FeedbackController)).toBe('satisfactionSurvey');
      expect(feature(OrdersController, OrdersController.prototype.salesMetrics)).toBe('analytics');
      expect(feature(OrdersController, OrdersController.prototype.receiptPdf)).toBe('pdfTickets');
    });
  });

  describe('sesión y panel', () => {
    it('/auth/profile expone los módulos efectivos del restaurante; el SUPERADMIN sin local queda igual', () => {
      const controller = new AuthController({} as any);
      const owner = { id: 'u1', role: 'OWNER', restaurant: { id: 'r1', planTier: 'PLUS', enabledFeatures: { reservations: true } } };
      expect(controller.getProfile({ user: owner } as any)).toMatchObject({
        id: 'u1',
        planTier: 'PLUS',
        features: { ...PLAN_DEFAULTS.PLUS, reservations: true },
      });
      const admin = { id: 'a1', role: 'SUPERADMIN', restaurant: null };
      expect(controller.getProfile({ user: admin } as any)).toBe(admin);
    });

    it('GET /restaurants/:id/features (también en Modo Dios)', async () => {
      const prisma: any = { restaurant: { findUnique: jest.fn().mockResolvedValue({ planTier: 'PLUS', enabledFeatures: null }) } };
      await expect(new PlansController(prisma).features('r1')).resolves.toMatchObject({ planTier: 'PLUS', features: PLAN_DEFAULTS.PLUS });
    });
  });

  describe('bot', () => {
    it('reservas fuera del plan: el bot no las toma aunque el local las tenga activadas', async () => {
      const ai = { parseOrderIntent: jest.fn().mockResolvedValue({
        intent: 'RESERVATION',
        orderType: 'DINE_IN',
        items: [],
        customerName: 'Ana',
        reservation: { people: 2, time: '8:00 pm' },
        readyToConfirm: true,
        customerConfirmed: true,
        responseToUser: 'Listo.',
      }) };
      const prisma: any = {
        restaurant: {
          findFirst: jest.fn().mockResolvedValue({
            id: 'rest-1', name: 'Betania', slug: 'betania', whatsappVerifyToken: 'tok', whatsappPhoneId: '9988776655', whatsappToken: 'EAAB',
            reservationsEnabled: true, reservationMode: 'AUTO', planTier: 'PLUS', enabledFeatures: null,
          }),
        },
        branch: { findMany: jest.fn().mockResolvedValue([]) },
        menuItem: { findMany: jest.fn().mockResolvedValue([]) },
        order: { create: jest.fn(), count: jest.fn().mockResolvedValue(0), findFirst: jest.fn().mockResolvedValue(null) },
        autoReply: { findMany: jest.fn().mockResolvedValue([]) },
        chatHistory: { findMany: jest.fn().mockResolvedValue([]), findFirst: jest.fn().mockResolvedValue(null), create: jest.fn() },
        restaurantTable: { findMany: jest.fn().mockResolvedValue([]) },
        reservation: { findMany: jest.fn(), create: jest.fn() },
        promotion: { findMany: jest.fn().mockResolvedValue([]) },
      };
      const module: TestingModule = await Test.createTestingModule({
        providers: [
          MetaWhatsAppService,
          { provide: AiService, useValue: ai },
          { provide: CustomersService, useValue: { findByPhone: jest.fn().mockResolvedValue({ id: 'c', termsAcceptedAt: new Date() }), safeTouch: jest.fn() } },
          { provide: OrdersGateway, useValue: { emitNewOrder: jest.fn() } },
          { provide: PrismaService, useValue: prisma },
        ],
      }).compile();
      const service = module.get(MetaWhatsAppService);
      const send = jest.spyOn(service, 'sendTextMessage').mockResolvedValue({});
      await service.processIncomingWebhook(
        {
          object: 'whatsapp_business_account',
          entry: [{ id: '1', changes: [{ value: { messaging_product: 'whatsapp', metadata: { display_phone_number: '1', phone_number_id: '9988776655' }, messages: [{ from: '573009876543', id: 'w1', timestamp: '1700000000', type: 'text', text: { body: 'para 2 a las 8' } }] }, field: 'messages' }] }],
        } as any,
        'tok',
      );
      expect(send.mock.calls.at(-1)?.[3]).toBe(RESERVATIONS_DISABLED_REPLY);
      expect(prisma.reservation.create).not.toHaveBeenCalled();
      // La IA recibe las reservas como apagadas
      expect(ai.parseOrderIntent.mock.calls[0][4].reservations).toMatchObject({ enabled: false });
    });
  });
});
