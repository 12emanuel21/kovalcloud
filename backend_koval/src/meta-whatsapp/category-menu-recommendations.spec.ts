import { Test, TestingModule } from '@nestjs/testing';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { MetaWhatsAppService } from './meta-whatsapp.service';
import { PrismaService } from '../prisma/prisma.service';
import { AiService } from '../ai/ai.service';
import { OrdersGateway } from '../orders/orders.gateway';
import { CustomersService } from '../customers/customers.service';
import { buildRecommendationRule, buildWaiterSystemPrompt } from './prompts/waiter.prompt';
import { buildCategoryMenuMessage, findCategoryItems } from './category-menu';
import { resolveRecommendationMode } from '../restaurants/recommendation-mode';
import { UpdateRestaurantDto } from '../restaurants/dto/update-restaurant.dto';
import { stripInternalRestaurantFields } from '../restaurants/sanitize-restaurant';

const URL = 'https://kovalcloud.com/menu/betania';
const MENU = [
  { id: 'h1', name: 'Hamburguesa Doble', price: 25000, compareAtPrice: 30000, isRecommended: false, category: { name: 'Hamburguesas' } },
  { id: 'h2', name: 'Hamburguesa Sencilla', price: 18000, compareAtPrice: null, isRecommended: false, category: { name: 'Hamburguesas' } },
  { id: 's1', name: 'Salchipapa Ranchera', price: 22000, compareAtPrice: 20000, isRecommended: false, category: { name: 'Comidas rápidas' } },
  { id: 'c1', name: 'Combo Patacón', price: 9000, compareAtPrice: null, isRecommended: true, category: { name: 'Acompañamientos' } },
  { id: 'b1', name: 'Gaseosa', price: 5000, compareAtPrice: null, isRecommended: false, category: { name: 'Bebidas' } },
];

describe('Menú escrito por categoría y sugerencias del asistente', () => {
  describe('listado por categoría', () => {
    it('encuentra la categoría sin tildes, mayúsculas ni plurales; si no, por el nombre del producto', () => {
      expect(findCategoryItems(MENU, 'Hamburguesas')?.items.map((i) => i.id)).toEqual(['h1', 'h2']);
      expect(findCategoryItems(MENU, 'hamburguesa')?.category).toBe('Hamburguesas');
      expect(findCategoryItems(MENU, 'BEBIDAS')?.items.map((i) => i.id)).toEqual(['b1']);
      expect(findCategoryItems(MENU, 'salchipapas')).toMatchObject({ category: 'salchipapas', items: [expect.objectContaining({ id: 's1' })] });
      expect(findCategoryItems(MENU, 'sushi')).toBeNull();
      expect(findCategoryItems(MENU, '')).toBeNull();
    });

    it('texto animado: intro con emojis, nombre y precio, el anterior tachado si hay oferta, cierre y el enlace a la carta al final', () => {
      const { category, items } = findCategoryItems(MENU, 'Hamburguesas')!;
      expect(buildCategoryMenuMessage(category, items, URL)).toBe(
        [
          '¡Claro que sí! 😋 Aquí tienes nuestras deliciosas opciones de *HAMBURGUESAS* 🍔:',
          '',
          '• Hamburguesa Sencilla — $18.000',
          '• Hamburguesa Doble — ~$30.000~ *$25.000* (-17%)',
          '',
          '¿Cuál se te antoja? Dime y te lo agrego al pedido 😉',
          `📲 Si prefieres ver fotos y pedir desde ahí: ${URL}`,
        ].join('\n'),
      );
      // Precio anterior menor que el actual: no es oferta
      expect(buildCategoryMenuMessage('Comidas', [MENU[2]], URL)).toContain('• Salchipapa Ranchera — $22.000\n');
      expect(buildCategoryMenuMessage('Vacía', [], URL)).toBeNull();
    });

    it('el prompt pide la categoría en menuCategory y deja el menú completo con el enlace', () => {
      const prompt = buildWaiterSystemPrompt({ restaurantName: 'Betania', dayPart: 'tarde', menu: '-' });
      expect(prompt).toContain('## Regla 1.3 — Productos de una categoría');
      expect(prompt).toContain('pon en menuCategory el nombre EXACTO de esa categoría del INVENTARIO');
      expect(prompt).toContain('No escribas tú el listado ni los precios');
      expect(prompt).toContain('Si pide el menú completo, "qué venden" o la carta, NO uses menuCategory');
    });
  });

  describe('modos de recomendación', () => {
    it('OFF: ninguna sugerencia de productos (queda la pregunta abierta de bebida)', () => {
      const rule = buildRecommendationRule({ mode: 'OFF', recommended: ['Combo Patacón'] });
      expect(rule).toContain('no sugieras ningún producto ni combo por su nombre');
      expect(rule).toContain('Solo aplica la pregunta abierta de bebida');
      expect(rule).not.toContain('Combo Patacón');
    });

    it('MANUAL: solo los marcados; sin marcados, ninguno', () => {
      const rule = buildRecommendationRule({ mode: 'MANUAL', recommended: ['Combo Patacón', 'Combo Patacón', ' '] });
      expect(rule).toContain('Productos o combos que el local quiere sugerir: "Combo Patacón".');
      expect(rule).toContain('No sugieras ningún otro producto por su nombre.');
      expect(rule).toContain('Respeta SIEMPRE las instrucciones especiales del local');
      expect(rule).toContain('Una sola sugerencia por pedido');
      expect(buildRecommendationRule({ mode: 'MANUAL', recommended: [] })).toContain('no sugieras ningún producto ni combo por su nombre');
    });

    it('AUTO: los marcados si hay; si no, un acompañamiento o combo compatible o la pregunta de bebida, nunca una bebida por su nombre', () => {
      expect(buildRecommendationRule({ mode: 'AUTO', recommended: ['Combo Patacón'] })).toContain('"Combo Patacón"');
      const rule = buildRecommendationRule({ mode: 'AUTO', recommended: [] });
      expect(rule).toContain('un acompañamiento o combo del INVENTARIO que combine con lo que pidió, o hacer solo la pregunta abierta de bebida');
      expect(rule).toContain('Nunca sugieras una bebida por su nombre.');
      expect(rule).toContain('Respeta SIEMPRE las instrucciones especiales del local');
    });

    it('sin configuración no se agrega la regla; con ella va después de la pregunta de bebida', () => {
      const base = { restaurantName: 'Betania', dayPart: 'tarde', menu: '-' };
      expect(buildRecommendationRule(null)).toBe('');
      expect(buildWaiterSystemPrompt(base)).not.toContain('## Regla 2.1');
      const prompt = buildWaiterSystemPrompt({ ...base, recommendation: { mode: 'MANUAL', recommended: ['Combo Patacón'] } });
      expect(prompt.indexOf('## Regla 2 —')).toBeLessThan(prompt.indexOf('## Regla 2.1'));
      expect(prompt.indexOf('## Regla 2.1')).toBeLessThan(prompt.indexOf('## Regla 3 —'));
    });

    it('ajuste del local: AUTO, MANUAL u OFF (valor desconocido = AUTO); no sale en la carta pública', () => {
      expect(['AUTO', 'MANUAL', 'OFF', 'otro', null].map(resolveRecommendationMode)).toEqual(['AUTO', 'MANUAL', 'OFF', 'AUTO', 'AUTO']);
      const errors = (body: Record<string, unknown>) =>
        validateSync(plainToInstance(UpdateRestaurantDto, body)).map((error) => error.property);
      expect(errors({ recommendationMode: 'MANUAL' })).toEqual([]);
      expect(errors({ recommendationMode: 'SIEMPRE' })).toEqual(['recommendationMode']);
      expect(stripInternalRestaurantFields({ id: 'r1', recommendationMode: 'OFF' })).toEqual({ id: 'r1' });
    });
  });

  describe('flujo del bot', () => {
    let service: MetaWhatsAppService;
    let ai: { parseOrderIntent: jest.Mock };
    let send: jest.SpyInstance;

    const build = async (restaurantExtra: Record<string, unknown>) => {
      ai = { parseOrderIntent: jest.fn() };
      const prisma: any = {
        restaurant: {
          findFirst: jest.fn().mockResolvedValue({
            id: 'rest-1',
            name: 'Betania',
            slug: 'betania',
            whatsappVerifyToken: 'tok',
            whatsappPhoneId: '9988776655',
            whatsappToken: 'EAAB',
            ...restaurantExtra,
          }),
        },
        branch: { findMany: jest.fn().mockResolvedValue([]) },
        menuItem: { findMany: jest.fn().mockResolvedValue(MENU) },
        order: { create: jest.fn(), count: jest.fn().mockResolvedValue(0), findFirst: jest.fn().mockResolvedValue(null) },
        autoReply: { findMany: jest.fn().mockResolvedValue([]) },
        chatHistory: { findMany: jest.fn().mockResolvedValue([]), findFirst: jest.fn().mockResolvedValue(null), create: jest.fn() },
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
    const run = async (body: string, aiResult: Record<string, unknown>) => {
      ai.parseOrderIntent.mockResolvedValueOnce(aiResult);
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

    it('"¿qué hamburguesas tienen?": el listado animado (sin repetir la frase de la IA) con precios de la BD y el enlace', async () => {
      await build({ recommendationMode: 'AUTO' });
      const sent = await run('¿qué hamburguesas tienen?', {
        intent: 'QUESTION',
        items: [],
        menuCategory: 'Hamburguesas',
        responseToUser: 'Claro, estas son nuestras hamburguesas:',
      });
      expect(sent).toContain('¡Claro que sí! 😋 Aquí tienes nuestras deliciosas opciones de *HAMBURGUESAS* 🍔:\n\n• Hamburguesa Sencilla — $18.000');
      expect(sent).not.toContain('Claro, estas son nuestras hamburguesas:');
      expect(sent).toContain('~$30.000~ *$25.000* (-17%)');
      expect(sent.trim().endsWith(`Si prefieres ver fotos y pedir desde ahí: ${URL}`)).toBe(true);
      // El enlace una sola vez
      expect(sent.split(URL)).toHaveLength(2);
    });

    it('saludo o menú completo: sin listado por categoría (flujo de siempre)', async () => {
      await build({ recommendationMode: 'AUTO' });
      const sent = await run('¿qué venden?', { intent: 'QUESTION', items: [], sendMenuLink: true, responseToUser: 'Te comparto la carta.' });
      expect(sent).not.toContain('*Hamburguesas*');
      expect(sent).toContain(`📲 Carta en vivo: ${URL}`);
    });

    it('la IA recibe el modo y los productos marcados; el inventario marca las ofertas', async () => {
      await build({ recommendationMode: 'MANUAL' });
      await run('un perro', { intent: 'QUESTION', items: [], responseToUser: 'Claro.' });
      expect(ai.parseOrderIntent.mock.calls[0][4]).toEqual({ recommendation: { mode: 'MANUAL', recommended: ['Combo Patacón'] } });
      const inventory: string = ai.parseOrderIntent.mock.calls[0][1];
      expect(inventory).toContain('Nombre: Hamburguesa Doble | Precio: 25000 | Oferta (antes 30000)');
      // Precio anterior menor: no es oferta
      expect(inventory).toContain('Nombre: Salchipapa Ranchera | Precio: 22000\n');
    });
  });
});
