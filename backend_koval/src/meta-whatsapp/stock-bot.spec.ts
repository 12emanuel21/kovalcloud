import { Test, TestingModule } from '@nestjs/testing';
import { MetaWhatsAppService } from './meta-whatsapp.service';
import { PrismaService } from '../prisma/prisma.service';
import { AiService } from '../ai/ai.service';
import { OrdersGateway } from '../orders/orders.gateway';
import { CustomersService } from '../customers/customers.service';
import { buildWaiterSystemPrompt } from './prompts/waiter.prompt';
import { buildOutOfStockReply, lineShortages, sameCategoryAlternatives, stockTag } from './stock-replies';
import { outOfStockError } from '../menu-items/stock';

const item = (id: string, name: string, price: number, category: string, stock: Partial<{ trackStock: boolean; stockQuantity: number | null; lowStockThreshold: number }> = {}) => ({
  id,
  name,
  price,
  isAvailable: true,
  trackStock: false,
  stockQuantity: null as number | null,
  lowStockThreshold: 3,
  category: { name: category },
  ...stock,
});

const MENU = [
  item('pollo', 'Pollo asado', 30000, 'Platos fuertes', { trackStock: true, stockQuantity: 0 }),
  item('costilla', 'Costilla BBQ', 32000, 'Platos fuertes', { trackStock: true, stockQuantity: 2 }),
  item('mojarra', 'Mojarra frita', 28000, 'Platos fuertes'),
  item('bandeja', 'Bandeja paisa', 26000, 'Platos fuertes', { trackStock: true, stockQuantity: 10 }),
  item('gaseosa', 'Gaseosa', 5000, 'Bebidas'),
];

describe('Bot · productos agotados y stock del día', () => {
  it('el inventario de la IA marca AGOTADO HOY y las unidades que quedan si son pocas', () => {
    expect(stockTag(MENU[0])).toBe(' | AGOTADO HOY');
    expect(stockTag(MENU[1])).toBe(' | Quedan 2');
    expect(stockTag(MENU[3])).toBe('');
    expect(stockTag(MENU[2])).toBe('');
  });

  it('alternativas: 1 o 2 disponibles de la misma categoría, del precio más parecido', () => {
    // Costilla (quedan 2) y Mojarra están a $2.000 del pollo: empate por nombre
    expect(sameCategoryAlternatives('pollo', MENU).map((m) => m.id)).toEqual(['costilla', 'mojarra']);
    expect(sameCategoryAlternatives('gaseosa', MENU)).toEqual([]);
  });

  it('respuesta: disculpa, lo que queda y opciones de la misma categoría', () => {
    const shortages = lineShortages(
      [
        { menuItemId: 'pollo', quantity: 1 },
        { menuItemId: 'costilla', quantity: 3 },
        { menuItemId: 'gaseosa', quantity: 9 },
      ],
      MENU,
    );
    expect(shortages).toEqual([
      { menuItemId: 'pollo', name: 'Pollo asado', requested: 1, available: 0 },
      { menuItemId: 'costilla', name: 'Costilla BBQ', requested: 3, available: 2 },
    ]);
    expect(buildOutOfStockReply(shortages, MENU)).toBe(
      [
        'Lo siento, por hoy se nos terminó *Pollo asado*. Te puedo ofrecer *Mojarra frita* o *Bandeja paisa*.',
        'De *Costilla BBQ* solo nos quedan 2 por hoy. Te puedo ofrecer *Mojarra frita* o *Bandeja paisa*.',
        '',
        '¿Cuál prefieres? Así ajusto tu pedido.',
      ].join('\n'),
    );
  });

  it('el prompt explica AGOTADO HOY, ofrecer de la misma categoría y nunca ponerlo en items', () => {
    const prompt = buildWaiterSystemPrompt({ restaurantName: 'Betania', dayPart: 'tarde', menu: '-' });
    expect(prompt).toContain('## Regla 1.4 — Productos agotados hoy');
    expect(prompt).toContain('ofrécele 1 o 2 opciones disponibles de la MISMA categoría del INVENTARIO');
    expect(prompt).toContain('NUNCA lo pongas en items.');
    expect(prompt).toContain('nunca pongas en items más de N');
  });

  describe('flujo del bot', () => {
    let service: MetaWhatsAppService;
    let ai: { parseOrderIntent: jest.Mock };
    let prisma: any;
    let tx: any;
    let gateway: { emitNewOrder: jest.Mock; emitStockAlerts: jest.Mock };
    let send: jest.SpyInstance;

    beforeEach(async () => {
      ai = { parseOrderIntent: jest.fn() };
      tx = {
        menuItem: {
          findMany: jest.fn().mockResolvedValue([{ id: 'costilla', name: 'Costilla BBQ', stockQuantity: 1, lowStockThreshold: 3 }]),
          updateMany: jest.fn().mockResolvedValue({ count: 1 }),
          findUnique: jest.fn(),
        },
        order: { create: jest.fn().mockImplementation(({ data }) => Promise.resolve({ id: 'o1', createdAt: new Date(), ...data })) },
      };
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
        chatHistory: { findMany: jest.fn().mockResolvedValue([]), findFirst: jest.fn().mockResolvedValue(null), create: jest.fn() },
        $transaction: jest.fn((fn: any) => fn(tx)),
      };
      gateway = { emitNewOrder: jest.fn(), emitStockAlerts: jest.fn() };
      const module: TestingModule = await Test.createTestingModule({
        providers: [
          MetaWhatsAppService,
          { provide: AiService, useValue: ai },
          {
            provide: CustomersService,
            useValue: {
              findByPhone: jest.fn().mockResolvedValue({ id: 'cust-1', termsAcceptedAt: new Date('2026-01-01') }),
              safeTouch: jest.fn().mockResolvedValue({ id: 'cust-1' }),
            },
          },
          { provide: OrdersGateway, useValue: gateway },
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
                    messages: [{ from: '573009876543', id: `wamid.${Math.random()}`, timestamp: '1700000000', type: 'text', text: { body: 'sí' } }],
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
    const order = (items: Array<[string, number]>, extra: Record<string, unknown> = {}) => ({
      intent: 'ORDER',
      orderType: 'TAKEAWAY',
      items: items.map(([productId, quantity]) => ({ productId, quantity })),
      customerName: 'Ana',
      paymentMethod: 'CASH',
      readyToConfirm: true,
      customerConfirmed: true,
      responseToUser: 'Listo.',
      ...extra,
    });

    it('la IA recibe el stock en el inventario', async () => {
      await run({ intent: 'QUESTION', items: [], responseToUser: 'Hola' });
      const inventory: string = ai.parseOrderIntent.mock.calls[0][1];
      expect(inventory).toContain('Nombre: Pollo asado | Precio: 30000 | AGOTADO HOY');
      expect(inventory).toContain('Nombre: Costilla BBQ | Precio: 32000 | Quedan 2');
      expect(inventory).toContain('Nombre: Mojarra frita | Precio: 28000\n');
    });

    it('nunca confirma ni registra un pedido con un producto agotado: ofrece alternativas', async () => {
      for (const extra of [{ customerConfirmed: false }, {}]) {
        const sent = await run(order([['pollo', 1]], extra));
        expect(sent).toContain('Lo siento, por hoy se nos terminó *Pollo asado*. Te puedo ofrecer *Costilla BBQ* o *Mojarra frita*.');
        expect(sent).not.toContain('¿Confirmas?');
      }
      expect(prisma.order.create).not.toHaveBeenCalled();
      expect(tx.order.create).not.toHaveBeenCalled();
    });

    it('con unidades: el pedido se registra en una transacción que las descuenta y avisa si quedan pocas', async () => {
      const sent = await run(order([['costilla', 1]]));
      expect(sent).toContain('✅ Pedido confirmado');
      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
      expect(tx.menuItem.updateMany).toHaveBeenCalledWith({
        where: { id: 'costilla', trackStock: true, stockQuantity: { gte: 1 } },
        data: { stockQuantity: { decrement: 1 } },
      });
      expect(tx.order.create.mock.calls[0][0].data.items.create).toEqual([expect.objectContaining({ menuItemId: 'costilla', stockReserved: true })]);
      expect(gateway.emitStockAlerts).toHaveBeenCalledWith('rest-1', [expect.objectContaining({ menuItemId: 'costilla', status: 'LOW_STOCK' })]);
    });

    it('sin productos de stock diario, el pedido se crea como siempre (sin transacción)', async () => {
      prisma.order.create.mockImplementation(({ data }: any) => Promise.resolve({ id: 'o2', createdAt: new Date(), ...data }));
      await run(order([['mojarra', 1]]));
      expect(prisma.$transaction).not.toHaveBeenCalled();
      expect(prisma.order.create).toHaveBeenCalledTimes(1);
    });

    it('carrera: si otro pedido se llevó las últimas al registrar, responde con alternativas', async () => {
      tx.menuItem.updateMany.mockResolvedValue({ count: 0 });
      tx.menuItem.findUnique.mockResolvedValue({ stockQuantity: 0 });
      const sent = await run(order([['costilla', 1]]));
      expect(sent).toContain('Lo siento, por hoy se nos terminó *Costilla BBQ*.');
      expect(tx.order.create).not.toHaveBeenCalled();
      expect(outOfStockError([{ menuItemId: 'x', name: 'X', requested: 1, available: 0 }]).getStatus()).toBe(409);
    });

    it('los agotados no salen en el listado por categoría ni como recomendados', async () => {
      prisma.restaurant.findFirst.mockResolvedValue({
        id: 'rest-1',
        name: 'Betania',
        slug: 'betania',
        whatsappVerifyToken: 'tok',
        whatsappPhoneId: '9988776655',
        whatsappToken: 'EAAB',
        recommendationMode: 'MANUAL',
      });
      prisma.menuItem.findMany.mockResolvedValue(MENU.map((m) => ({ ...m, isRecommended: m.id === 'pollo' || m.id === 'bandeja' })));
      const sent = await run({ intent: 'QUESTION', items: [], menuCategory: 'Platos fuertes', responseToUser: 'Claro:' });
      expect(sent).not.toContain('Pollo asado');
      expect(sent).toContain('• Costilla BBQ — $32.000');
      expect(ai.parseOrderIntent.mock.calls[0][4]).toEqual({ recommendation: { mode: 'MANUAL', recommended: ['Bandeja paisa'] } });
    });
  });
});
