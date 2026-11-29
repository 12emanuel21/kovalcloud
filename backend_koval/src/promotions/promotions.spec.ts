import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { MetaWhatsAppService } from '../meta-whatsapp/meta-whatsapp.service';
import { PrismaService } from '../prisma/prisma.service';
import { AiService } from '../ai/ai.service';
import { OrdersGateway } from '../orders/orders.gateway';
import { CustomersService } from '../customers/customers.service';
import { sameCategory } from '../meta-whatsapp/category-menu';
import { buildPromotionsRule, buildWaiterSystemPrompt } from '../meta-whatsapp/prompts/waiter.prompt';
import { CreatePromotionDto } from './dto/promotion.dto';
import { PromotionsService } from './promotions.service';
import { PROMOTION_PLACEHOLDER, PROMOTION_TEMPLATES } from './promotion-templates';
import { loadActivePromotions, pickPromotion, promotionSessionStart, wasPromotionOffered } from './promotion-engine';

const CATEGORY_PROMO = {
  id: 'p-cat',
  title: '3x2 Perros Express',
  messageTemplate: '🔥 *¡PROMO EXCLUSIVA!* Hoy 3x2 en Perros Express 😋',
  triggerType: 'ON_CATEGORY',
  categoryName: 'Perros',
  isActive: true,
};
const CONFIRM_PROMO = {
  id: 'p-conf',
  title: 'Salchipapa + Gaseosa Gratis',
  messageTemplate: '🤩 *¡HOY ES TU DÍA DE SUERTE!* Tu Salchipapa + Gaseosa GRATIS. Dime "con la promo" y la añadimos.',
  triggerType: 'BEFORE_CONFIRM',
  categoryName: null,
  isActive: true,
};
const GREETING_PROMO = {
  id: 'p-greet',
  title: 'Bienvenida VIP',
  messageTemplate: '🎉 *¡Qué alegría tenerte por aquí!* Hoy el domicilio de tu primer pedido va por cuenta de la casa.',
  triggerType: 'ON_GREETING',
  categoryName: null,
  isActive: true,
};

describe('Promociones "gancho"', () => {
  describe('CRUD del panel', () => {
    const build = () => {
      const prisma: any = {
        promotion: {
          findMany: jest.fn().mockResolvedValue([]),
          findFirst: jest.fn(),
          create: jest.fn(({ data }: any) => Promise.resolve({ id: 'new', ...data })),
          update: jest.fn(({ where, data }: any) => Promise.resolve({ id: where.id, ...data })),
          delete: jest.fn().mockResolvedValue({}),
        },
      };
      return { prisma, service: new PromotionsService(prisma) };
    };

    it('crea dentro del restaurante, activa por defecto; ON_CATEGORY exige categoría', async () => {
      const { prisma, service } = build();
      await service.create('rest-1', { ...CATEGORY_PROMO, isActive: undefined } as any);
      expect(prisma.promotion.create.mock.calls[0][0].data).toEqual({
        restaurantId: 'rest-1',
        title: '3x2 Perros Express',
        messageTemplate: CATEGORY_PROMO.messageTemplate,
        triggerType: 'ON_CATEGORY',
        categoryName: 'Perros',
        isActive: true,
      });
      await expect(service.create('rest-1', { ...CATEGORY_PROMO, categoryName: ' ' } as any)).rejects.toBeInstanceOf(BadRequestException);
      // Fuera de ON_CATEGORY la categoría no se guarda
      await service.create('rest-1', { ...CONFIRM_PROMO, categoryName: 'Perros' } as any);
      expect(prisma.promotion.create.mock.calls[1][0].data.categoryName).toBeNull();
    });

    it('una plantilla no se guarda con los [corchetes] sin llenar', async () => {
      const { prisma, service } = build();
      const template = PROMOTION_TEMPLATES.find((t) => t.id === 'dia-de-suerte')!;
      expect(template.messageTemplate).toContain('🤩 *¡HOY ES TU DÍA DE SUERTE!* Tenemos una promoción especial preparada para ti');
      await expect(service.create('rest-1', { ...template } as any)).rejects.toThrow('Reemplaza el texto entre [corchetes]');
      expect(prisma.promotion.create).not.toHaveBeenCalled();
      // Las plantillas cubren los tres momentos y todas tienen algo que completar
      expect(new Set(service.templates().map((t) => t.triggerType))).toEqual(new Set(['ON_CATEGORY', 'BEFORE_CONFIRM', 'ON_GREETING']));
      expect(service.templates().every((t) => PROMOTION_PLACEHOLDER.test(t.messageTemplate))).toBe(true);
    });

    it('editar y borrar solo dentro del restaurante; al cambiar de momento se limpia la categoría', async () => {
      const { prisma, service } = build();
      prisma.promotion.findFirst.mockResolvedValueOnce(null);
      await expect(service.update('rest-2', 'p-cat', { isActive: false })).rejects.toBeInstanceOf(NotFoundException);
      expect(prisma.promotion.findFirst).toHaveBeenCalledWith({ where: { id: 'p-cat', restaurantId: 'rest-2' } });

      prisma.promotion.findFirst.mockResolvedValueOnce(CATEGORY_PROMO);
      await service.update('rest-1', 'p-cat', { triggerType: 'BEFORE_CONFIRM' });
      expect(prisma.promotion.update.mock.calls[0][0]).toEqual({ where: { id: 'p-cat' }, data: { triggerType: 'BEFORE_CONFIRM', categoryName: null } });

      prisma.promotion.findFirst.mockResolvedValueOnce(CATEGORY_PROMO);
      await expect(service.update('rest-1', 'p-cat', { categoryName: null })).rejects.toBeInstanceOf(BadRequestException);

      prisma.promotion.findFirst.mockResolvedValueOnce(null);
      await expect(service.remove('rest-2', 'p-cat')).rejects.toBeInstanceOf(NotFoundException);
      prisma.promotion.findFirst.mockResolvedValueOnce(CATEGORY_PROMO);
      await expect(service.remove('rest-1', 'p-cat')).resolves.toEqual({ id: 'p-cat', deleted: true });
      expect(prisma.promotion.delete).toHaveBeenCalledWith({ where: { id: 'p-cat' } });
    });

    it('DTO: momento válido, título y mensaje obligatorios', () => {
      const errors = (body: Record<string, unknown>) =>
        validateSync(plainToInstance(CreatePromotionDto, body)).map((error) => error.property);
      expect(errors({ title: 'Promo', messageTemplate: 'Un mensaje promocional', triggerType: 'ON_GREETING' })).toEqual([]);
      expect(errors({ title: 'Promo', messageTemplate: 'Un mensaje promocional', triggerType: 'SIEMPRE' })).toEqual(['triggerType']);
      expect(errors({ title: ' ', messageTemplate: 'corto', triggerType: 'ON_GREETING' })).toEqual(['title', 'messageTemplate']);
    });
  });

  describe('motor', () => {
    it('elige la promoción del momento; ON_CATEGORY solo con su categoría (sin tildes ni plurales)', () => {
      const all = [CATEGORY_PROMO, CONFIRM_PROMO, GREETING_PROMO, { ...CONFIRM_PROMO, id: 'off', isActive: false }];
      expect(pickPromotion(all, 'BEFORE_CONFIRM')?.id).toBe('p-conf');
      expect(pickPromotion(all, 'ON_GREETING')?.id).toBe('p-greet');
      expect(pickPromotion(all, 'ON_CATEGORY', ['perro'])?.id).toBe('p-cat');
      expect(pickPromotion(all, 'ON_CATEGORY', ['Hamburguesas'])).toBeNull();
      expect(pickPromotion([{ ...CONFIRM_PROMO, isActive: false }], 'BEFORE_CONFIRM')).toBeNull();
      expect(sameCategory('Perros', 'Perros calientes')).toBe(true);
      expect(sameCategory('Papas', 'Salchipapas')).toBe(false);
    });

    it('la conversación empieza en el mensaje más viejo de la sesión o hace 3 h (nunca antes de un reinicio)', () => {
      const now = new Date('2026-11-29T20:00:00Z');
      const ttl = 3 * 3_600_000;
      expect(promotionSessionStart(now, ttl, new Date('2026-11-29T19:50:00Z'), null).toISOString()).toBe('2026-11-29T17:00:00.000Z');
      expect(promotionSessionStart(now, ttl, new Date('2026-11-29T15:00:00Z'), null).toISOString()).toBe('2026-11-29T15:00:00.000Z');
      expect(promotionSessionStart(now, ttl, null, new Date('2026-11-29T19:00:00Z')).toISOString()).toBe('2026-11-29T19:00:00.000Z');
    });

    it('si la BD falla: sin promociones y, ante la duda, no se repite', async () => {
      const broken: any = { promotion: { findMany: jest.fn().mockRejectedValue(new Error('db')) }, chatHistory: { findFirst: jest.fn().mockRejectedValue(new Error('db')) } };
      await expect(loadActivePromotions(broken, 'rest-1')).resolves.toEqual([]);
      await expect(wasPromotionOffered(broken, { restaurantId: 'r', customerPhone: '57', text: 'x', since: new Date() })).resolves.toBe(true);
      await expect(loadActivePromotions({}, 'rest-1')).resolves.toEqual([]);
    });

    it('regla del prompt: la IA no las anuncia y nunca cambia precios; sin promociones no se agrega', () => {
      expect(buildPromotionsRule([])).toBe('');
      const base = { restaurantName: 'Betania', dayPart: 'tarde', menu: '-' };
      expect(buildWaiterSystemPrompt(base)).not.toContain('Regla 2.2');
      const prompt = buildWaiterSystemPrompt({ ...base, promotions: [CONFIRM_PROMO] });
      expect(prompt).toContain('## Regla 2.2 — Promociones del local');
      expect(prompt).toContain('"Salchipapa + Gaseosa Gratis": 🤩 *¡HOY ES TU DÍA DE SUERTE!*');
      expect(prompt).toContain('tú no las anuncies ni las repitas por iniciativa propia');
      expect(prompt).toContain('NUNCA inventes descuentos, regalos ni precios');
      expect(prompt.indexOf('## Regla 2.2')).toBeLessThan(prompt.indexOf('## Regla 3 —'));
    });
  });

  describe('flujo del bot', () => {
    let service: MetaWhatsAppService;
    let ai: { parseOrderIntent: jest.Mock };
    let prisma: any;
    let send: jest.SpyInstance;
    const URL = 'https://kovalcloud.com/menu/betania';
    const MENU = [
      { id: 'p1', name: 'Perro Express', price: 12000, isAvailable: true, category: { name: 'Perros' } },
      { id: 'p2', name: 'Perro Suizo', price: 16000, isAvailable: true, category: { name: 'Perros' } },
      { id: 'h1', name: 'Hamburguesa Doble', price: 25000, isAvailable: true, description: 'Con papas a la francesa y ensalada', category: { name: 'Hamburguesas' } },
    ];

    const build = async (promotions: unknown[] | Error, offeredAlready = false) => {
      ai = { parseOrderIntent: jest.fn() };
      prisma = {
        restaurant: {
          findFirst: jest.fn().mockResolvedValue({
            id: 'rest-1',
            name: 'Betania',
            slug: 'betania',
            whatsappVerifyToken: 'tok',
            whatsappPhoneId: '9988776655',
            whatsappToken: 'EAAB',
          }),
        },
        branch: { findMany: jest.fn().mockResolvedValue([]) },
        menuItem: { findMany: jest.fn().mockResolvedValue(MENU) },
        order: { create: jest.fn(), count: jest.fn().mockResolvedValue(0), findFirst: jest.fn().mockResolvedValue(null) },
        autoReply: { findMany: jest.fn().mockResolvedValue([]) },
        chatHistory: {
          findMany: jest.fn().mockResolvedValue([]),
          // El primer findFirst es el último reinicio de contexto; los demás, "¿ya se ofreció?"
          findFirst: jest.fn().mockImplementation(({ where }: any) =>
            Promise.resolve(where.message?.contains && offeredAlready ? { id: 'h-1' } : null),
          ),
          create: jest.fn(),
        },
        promotion: {
          findMany: promotions instanceof Error ? jest.fn().mockRejectedValue(promotions) : jest.fn().mockResolvedValue(promotions),
        },
      };
      const module: TestingModule = await Test.createTestingModule({
        providers: [
          MetaWhatsAppService,
          { provide: AiService, useValue: ai },
          {
            provide: CustomersService,
            useValue: {
              findByPhone: jest.fn().mockResolvedValue({ id: 'cust-1', termsAcceptedAt: new Date('2026-01-01') }),
              safeTouch: jest.fn(),
            },
          },
          { provide: OrdersGateway, useValue: { emitNewOrder: jest.fn() } },
          { provide: PrismaService, useValue: prisma },
        ],
      }).compile();
      service = module.get(MetaWhatsAppService);
      send = jest.spyOn(service, 'sendTextMessage').mockResolvedValue({});
    };

    const run = async (body: string, aiResult?: Record<string, unknown>) => {
      if (aiResult) ai.parseOrderIntent.mockResolvedValueOnce(aiResult);
      await service.processIncomingWebhook(
        {
          object: 'whatsapp_business_account',
          entry: [
            {
              id: '1',
              changes: [
                {
                  value: {
                    messaging_product: 'whatsapp',
                    metadata: { display_phone_number: '1', phone_number_id: '9988776655' },
                    messages: [{ from: '573009876543', id: `wamid.${Math.random()}`, timestamp: '1700000000', type: 'text', text: { body } }],
                  },
                  field: 'messages',
                },
              ],
            },
          ],
        } as any,
        'tok',
      );
      return send.mock.calls.at(-1)?.[3] as string;
    };

    const readyOrder = {
      intent: 'ORDER',
      orderType: 'TAKEAWAY',
      items: [{ productId: 'p1', quantity: 2 }],
      customerName: 'Ana',
      paymentMethod: 'CASH',
      readyToConfirm: true,
      customerConfirmed: false,
      responseToUser: '¡Perfecto! Te dejo el resumen 🙌',
    };

    it('ON_CATEGORY: el gancho va antes del listado animado de esa categoría', async () => {
      await build([CATEGORY_PROMO]);
      const sent = await run('¿qué perros tienen?', { intent: 'QUESTION', items: [], menuCategory: 'Perros', responseToUser: 'Claro, estos son:' });
      expect(sent.startsWith(`${CATEGORY_PROMO.messageTemplate}\n\n¡Claro que sí! 😋 Aquí tienes nuestras deliciosas opciones de *PERROS* 🌭:`)).toBe(true);
      expect(sent).toContain('• Perro Express — $12.000\n• Perro Suizo — $16.000');
      expect(sent.trim().endsWith(URL)).toBe(true);
    });

    it('ON_CATEGORY de otra categoría no aparece; ya ofrecida en la conversación, tampoco', async () => {
      await build([CATEGORY_PROMO]);
      expect(await run('¿y hamburguesas?', { intent: 'QUESTION', items: [], menuCategory: 'Hamburguesas', responseToUser: 'Claro:' })).not.toContain('PROMO');
      await build([CATEGORY_PROMO], true);
      expect(await run('¿qué perros tienen?', { intent: 'QUESTION', items: [], menuCategory: 'Perros', responseToUser: 'Claro:' })).not.toContain('PROMO');
    });

    it('BEFORE_CONFIRM: justo antes del resumen con "¿Confirmas?", una sola vez por conversación', async () => {
      await build([CONFIRM_PROMO]);
      const sent = await run('a nombre de Ana, en efectivo', readyOrder);
      const promoAt = sent.indexOf(CONFIRM_PROMO.messageTemplate);
      expect(promoAt).toBeGreaterThan(sent.indexOf('Te dejo el resumen'));
      expect(promoAt).toBeLessThan(sent.indexOf('🛍️ *Para recoger*'));
      expect(sent.trim().endsWith('¿Confirmas?')).toBe(true);
      // Se busca en los mensajes del bot de esta conversación
      const lookup = prisma.chatHistory.findFirst.mock.calls.map(([args]: any) => args).find((args: any) => args.where.message?.contains);
      expect(lookup.where).toMatchObject({ restaurantId: 'rest-1', customerPhone: '573009876543', role: 'model', message: { contains: CONFIRM_PROMO.messageTemplate } });

      await build([CONFIRM_PROMO], true);
      const again = await run('mejor que sean 3', { ...readyOrder, items: [{ productId: 'p1', quantity: 3 }] });
      expect(again).not.toContain('DÍA DE SUERTE');
      expect(again).toContain('¿Confirmas?');
    });

    it('ON_GREETING: con el saludo rápido (sin IA)', async () => {
      await build([GREETING_PROMO]);
      const sent = await run('hola');
      expect(sent).toContain(GREETING_PROMO.messageTemplate);
      expect(sent).toContain(`📲 Carta en vivo: ${URL}`);
      expect(ai.parseOrderIntent).not.toHaveBeenCalled();
    });

    it('la IA recibe las promociones activas y el inventario trae la descripción del plato', async () => {
      await build([CONFIRM_PROMO]);
      await run('una hamburguesa doble', { intent: 'ORDER', items: [], responseToUser: '¡Buenísima elección! 😋' });
      expect(ai.parseOrderIntent.mock.calls[0][4]).toEqual({ promotions: [{ title: CONFIRM_PROMO.title, messageTemplate: CONFIRM_PROMO.messageTemplate }] });
      expect(ai.parseOrderIntent.mock.calls[0][1]).toContain('Nombre: Hamburguesa Doble | Precio: 25000 | Descripción: Con papas a la francesa y ensalada');
    });

    it('si las promociones fallan, el chat responde igual (y la IA se llama como antes)', async () => {
      await build(new Error('tabla no migrada'));
      const sent = await run('a nombre de Ana, en efectivo', readyOrder);
      expect(sent).toContain('¿Confirmas?');
      expect(ai.parseOrderIntent.mock.calls[0]).toHaveLength(4);
    });
  });
});
