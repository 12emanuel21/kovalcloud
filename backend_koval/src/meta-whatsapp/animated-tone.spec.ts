import { Test, TestingModule } from '@nestjs/testing';
import { AI_FALLBACK_REPLY, MetaWhatsAppService } from './meta-whatsapp.service';
import { PrismaService } from '../prisma/prisma.service';
import { AiService } from '../ai/ai.service';
import { OrdersGateway } from '../orders/orders.gateway';
import { CustomersService } from '../customers/customers.service';
import { CATEGORY_MENU_CLOSING, CATEGORY_MENU_MAX_ITEMS, buildCategoryMenuMessage, categoryEmoji, categoryFollowUp } from './category-menu';
import { WAITER_SYSTEM_PROMPT, buildRecommendationRule } from './prompts/waiter.prompt';

const URL = 'https://kovalcloud.com/menu/betania';
const SALCHIPAPAS = [
  { name: 'Salchipapa Especial', price: 24000, compareAtPrice: 28000, category: { name: 'Salchipapas' } },
  { name: 'Salchipapa Sencilla', price: 15500, compareAtPrice: null, category: { name: 'Salchipapas' } },
];

describe('Tono animado y sugerencias Sí/No', () => {
  describe('listado por categoría', () => {
    it('intro animada con la categoría en mayúsculas y sus emojis, viñetas con los precios exactos de la BD, cierre y enlace', () => {
      const message = buildCategoryMenuMessage('Salchipapas', SALCHIPAPAS, URL)!;
      expect(message.split('\n')).toEqual([
        '¡Claro que sí! 😋 Aquí tienes nuestras deliciosas opciones de *SALCHIPAPAS* 🍟🌭:',
        '',
        '• Salchipapa Sencilla — $15.500',
        '• Salchipapa Especial — ~$28.000~ *$24.000* (-14%)',
        '',
        CATEGORY_MENU_CLOSING,
        `📲 Si prefieres ver fotos y pedir desde ahí: ${URL}`,
      ]);
    });

    it('emojis moderados según la categoría (1 o 2) y uno genérico si no se reconoce', () => {
      expect(categoryEmoji('Hamburguesas')).toBe('🍔');
      expect(categoryEmoji('Perros calientes')).toBe('🌭');
      expect(categoryEmoji('Bebidas frías')).toBe('🥤');
      expect(categoryEmoji('Chocolates')).not.toBe('🥤');
      expect(categoryEmoji('Especiales de la casa')).toBe('🍽️');
      expect([...categoryEmoji('Salchipapas')].length).toBeLessThanOrEqual(2);
    });

    it('con promoción, seguimiento de la IA y categorías grandes', () => {
      const many = Array.from({ length: CATEGORY_MENU_MAX_ITEMS + 2 }, (_, i) => ({ name: `Perro ${i + 1}`, price: 10000 + i, category: { name: 'Perros' } }));
      const message = buildCategoryMenuMessage('Perros', many, URL, { promotion: '🔥 3x2 hoy', followUp: '¿Para domicilio o recoger?' })!;
      expect(message.startsWith('🔥 3x2 hoy\n\n¡Claro que sí! 😋')).toBe(true);
      expect(message).toContain('…y 2 más en la carta.\n\n¿Para domicilio o recoger?\n📲');
      expect(message).not.toContain(CATEGORY_MENU_CLOSING);
    });

    it('de la frase de la IA queda solo la pregunta del siguiente paso (la intro la pone el listado)', () => {
      expect(categoryFollowUp('Claro, estas son nuestras salchipapas:')).toBeNull();
      expect(categoryFollowUp('Claro.')).toBeNull();
      expect(categoryFollowUp('Claro, estas son:\n¿Lo quieres a domicilio o para recoger?')).toBe('¿Lo quieres a domicilio o para recoger?');
      expect(categoryFollowUp(undefined)).toBeNull();
    });
  });

  describe('flujo del bot', () => {
    let service: MetaWhatsAppService;
    let ai: { parseOrderIntent: jest.Mock };
    let send: jest.SpyInstance;

    beforeEach(async () => {
      ai = { parseOrderIntent: jest.fn() };
      const prisma: any = {
        restaurant: {
          findFirst: jest.fn().mockResolvedValue({ id: 'rest-1', name: 'Betania', slug: 'betania', whatsappVerifyToken: 'tok', whatsappPhoneId: '9988776655', whatsappToken: 'EAAB' }),
        },
        branch: { findMany: jest.fn().mockResolvedValue([]) },
        menuItem: { findMany: jest.fn().mockResolvedValue(SALCHIPAPAS.map((item, i) => ({ id: `s${i}`, isAvailable: true, ...item }))) },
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
            useValue: { findByPhone: jest.fn().mockResolvedValue({ id: 'cust-1', termsAcceptedAt: new Date('2026-01-01') }), safeTouch: jest.fn() },
          },
          { provide: OrdersGateway, useValue: { emitNewOrder: jest.fn() } },
          { provide: PrismaService, useValue: prisma },
        ],
      }).compile();
      service = module.get(MetaWhatsAppService);
      send = jest.spyOn(service, 'sendTextMessage').mockResolvedValue({});
    });

    const run = async (aiResult: Record<string, unknown>) => {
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
                    messages: [{ from: '573009876543', id: `wamid.${Math.random()}`, timestamp: '1700000000', type: 'text', text: { body: '¿qué salchipapas tienen?' } }],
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

    it('la pregunta de la IA reemplaza el cierre por defecto; precios intactos desde la BD', async () => {
      const sent = await run({ intent: 'QUESTION', items: [], menuCategory: 'salchipapas', responseToUser: 'Claro:\n¿Y cómo te gustaría el pedido: domicilio o recoger?' });
      expect(sent.startsWith('¡Claro que sí! 😋 Aquí tienes nuestras deliciosas opciones de *SALCHIPAPAS* 🍟🌭:')).toBe(true);
      expect(sent).toContain('• Salchipapa Sencilla — $15.500\n• Salchipapa Especial — ~$28.000~ *$24.000* (-14%)');
      expect(sent).toContain('¿Y cómo te gustaría el pedido: domicilio o recoger?\n📲');
      expect(sent).not.toContain(CATEGORY_MENU_CLOSING);
    });

    it('si la IA no escribió nada, va solo el listado (sin el mensaje de respaldo)', async () => {
      const sent = await run({ intent: 'QUESTION', items: [], menuCategory: 'Salchipapas', responseToUser: '' });
      expect(sent).not.toContain(AI_FALLBACK_REPLY);
      expect(sent).toContain(CATEGORY_MENU_CLOSING);
    });
  });

  describe('prompt', () => {
    it('tono cálido de anfitrión colombiano con 1 a 3 emojis bien ubicados', () => {
      expect(WAITER_SYSTEM_PROMPT).toContain('## Estilo (un buen anfitrión colombiano)');
      expect(WAITER_SYSTEM_PROMPT).toContain('Cálido, entusiasta y natural');
      expect(WAITER_SYSTEM_PROMPT).toContain('Emojis: de 1 a 3 por mensaje, bien ubicados');
      expect(WAITER_SYSTEM_PROMPT).not.toContain('MÁXIMO 1 por mensaje');
    });

    it('MANUAL y AUTO: sugerencia como pregunta Sí/No con "añadir" y sin acompañamientos que el plato ya incluye', () => {
      const rules = [
        buildRecommendationRule({ mode: 'MANUAL', recommended: ['Papas a la francesa'] }),
        buildRecommendationRule({ mode: 'AUTO', recommended: ['Papas a la francesa'] }),
        buildRecommendationRule({ mode: 'AUTO', recommended: [] }),
      ];
      for (const rule of rules) {
        expect(rule).toContain('revisa el nombre y la descripción del plato que pidió en el INVENTARIO: NUNCA sugieras un acompañamiento que ese plato ya incluye');
        expect(rule).toContain('si la hamburguesa ya trae papas, no ofrezcas papas');
        expect(rule).toContain('pregunta directa de Sí o No con la palabra "añadir": "¿Deseas añadir [producto sugerido]?"');
        expect(rule).toContain('"¿Deseas añadir unas papas fritas para acompañar?"');
      }
      expect(rules[2]).toContain('Si todo lo que combinaría ya viene incluido en el plato, no sugieras nada');
      // OFF: no hay sugerencias
      expect(buildRecommendationRule({ mode: 'OFF', recommended: [] })).not.toContain('añadir');
    });
  });
});
