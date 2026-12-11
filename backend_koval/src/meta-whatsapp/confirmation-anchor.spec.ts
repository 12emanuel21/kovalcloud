import { Test, TestingModule } from '@nestjs/testing';
import { MetaWhatsAppService } from './meta-whatsapp.service';
import { PrismaService } from '../prisma/prisma.service';
import { AiService } from '../ai/ai.service';
import { OrdersGateway } from '../orders/orders.gateway';
import { CustomersService } from '../customers/customers.service';
import { applyConfirmedSummary, lastBotMessage, OrderDraftMemory } from './order-draft';

/**
 * La confirmación se ancla al resumen: al aceptar se registra lo que mostró el último resumen con
 * "¿Confirmas?", y sin un resumen como último mensaje del bot no hay nada que confirmar.
 * Caso real (TE AMO MIAMI, 10-dic): la adición quedó bien en el #02, pero el "gracias" siguiente
 * registró otra vez el pedido original como #03.
 */
describe('Resumen pendiente (OrderDraftMemory)', () => {
  const summary = {
    intent: 'ORDER',
    items: [{ productId: 'a', quantity: 1 }],
    addToPreviousOrder: true,
    readyToConfirm: true,
    customerConfirmed: false,
    responseToUser: '',
  } as any;

  it('solo vale si el último mensaje del bot es ese mismo resumen; otro mensaje o un registro lo anulan', () => {
    const memory = new OrderDraftMemory();
    memory.setPendingSummary('r', '1', summary, ' ➕ Agregar...\n¿Confirmas? ');
    expect(memory.pendingSummary('r', '1', '➕ Agregar...\n¿Confirmas?')).toEqual(summary);
    expect(memory.pendingSummary('r', '1', 'otro mensaje')).toBeNull();
    expect(memory.pendingSummary('r', '2', '➕ Agregar...\n¿Confirmas?')).toBeNull();
    memory.setPendingSummary('r', '1', null, 'respuesta sin resumen');
    expect(memory.pendingSummary('r', '1', '➕ Agregar...\n¿Confirmas?')).toBeNull();
    memory.setPendingSummary('r', '1', summary, 'R');
    memory.forget('r', '1');
    expect(memory.pendingSummary('r', '1', 'R')).toBeNull();
  });

  it('applyConfirmedSummary registra lo del resumen (adición incluida) con la respuesta de este turno', () => {
    const ai = { intent: 'QUESTION', items: [], addToPreviousOrder: false, readyToConfirm: false, customerConfirmed: false, responseToUser: '¡Listo!' } as any;
    expect(applyConfirmedSummary(ai, summary)).toMatchObject({
      intent: 'ORDER',
      items: [{ productId: 'a', quantity: 1 }],
      addToPreviousOrder: true,
      customerConfirmed: true,
      responseToUser: '¡Listo!',
    });
  });

  it('lastBotMessage: el último mensaje del bot (no del cliente ni del equipo)', () => {
    expect(lastBotMessage([{ role: 'model', message: 'a' }, { role: 'user', message: 'b' }, { role: 'agent', message: 'c' }])).toBe('a');
    expect(lastBotMessage([{ role: 'user', message: 'hola' }])).toBeNull();
  });
});

describe('Bot · confirmación anclada al resumen (caso real: adición y "gracias")', () => {
  const MENU = [
    { id: 'salchi', name: 'La Miami 3 Carnes Para 3', price: 32800, isAvailable: true, trackStock: false, stockQuantity: null, lowStockThreshold: 3, category: { name: 'Salchipapas' } },
    { id: 'perro', name: 'Especial Hot Dog Miami', price: 12800, isAvailable: true, trackStock: false, stockQuantity: null, lowStockThreshold: 3, category: { name: 'Perros' } },
    { id: 'burger', name: 'Miami Burger Especial', price: 22800, isAvailable: true, trackStock: false, stockQuantity: null, lowStockThreshold: 3, category: { name: 'Hamburguesas' } },
  ];
  // Pedido #02 ya registrado y en cocina (sin pago ni link): admite adiciones
  const ORDER_02 = {
    id: 'o-02',
    restaurantId: 'rest-1',
    customerPhone: '573009876543',
    status: 'PREPARING',
    subtotal: 45600,
    total: 53600,
    notes: null,
    paymentStatus: 'PENDING',
    paymentReference: null,
    createdAt: new Date(),
  };

  let service: MetaWhatsAppService;
  let ai: { parseOrderIntent: jest.Mock };
  let prisma: any;
  let send: jest.SpyInstance;
  let history: Array<{ role: string; message: string; createdAt: Date }>;

  beforeEach(async () => {
    history = [{ role: 'model', message: '✅ Pedido registrado. Tu turno es el #02.', createdAt: new Date() }];
    ai = { parseOrderIntent: jest.fn() };
    prisma = {
      restaurant: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'rest-1',
          name: 'TE AMO MIAMI',
          slug: 'te-amo-miami',
          whatsappVerifyToken: 'tok',
          whatsappPhoneId: '9988776655',
          whatsappToken: 'EAAB',
        }),
      },
      branch: { findMany: jest.fn().mockResolvedValue([]) },
      menuItem: { findMany: jest.fn().mockResolvedValue(MENU) },
      order: {
        findFirst: jest.fn().mockImplementation(({ where, select }: any = {}) => {
          if (where?.paymentReference === null) return Promise.resolve(ORDER_02); // pedido abierto para sumar
          if (select?.createdAt) return Promise.resolve({ createdAt: ORDER_02.createdAt });
          return Promise.resolve(null);
        }),
        count: jest.fn().mockResolvedValue(1),
        update: jest.fn().mockImplementation(({ data }: any) => Promise.resolve({ ...ORDER_02, total: 76400, ...data, items: [] })),
        create: jest.fn().mockImplementation(({ data }: any) => Promise.resolve({ id: 'o-03', createdAt: new Date(), ...data })),
      },
      autoReply: { findMany: jest.fn().mockResolvedValue([]) },
      // Historial real: lo que el bot guarda en un turno es lo que lee en el siguiente
      chatHistory: {
        findMany: jest.fn().mockImplementation(() => Promise.resolve([...history].reverse())),
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockImplementation(({ data }: any) => {
          history.push({ role: data.role, message: data.message, createdAt: new Date() });
          return Promise.resolve({});
        }),
      },
      $transaction: jest.fn((fn: any) => (typeof fn === 'function' ? fn(prisma) : Promise.all(fn))),
    };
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
        { provide: OrdersGateway, useValue: { emitNewOrder: jest.fn(), emitOrderUpdated: jest.fn(), emitStockAlerts: jest.fn() } },
        { provide: PrismaService, useValue: prisma },
      ],
    }).compile();
    service = module.get(MetaWhatsAppService);
    send = jest.spyOn(service, 'sendTextMessage').mockResolvedValue({});
  });

  const run = async (body: string, aiResult: Record<string, unknown>) => {
    ai.parseOrderIntent.mockResolvedValueOnce({ addToPreviousOrder: false, readyToConfirm: false, customerConfirmed: false, ...aiResult });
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

  const OLD_CART = [
    { productId: 'salchi', quantity: 1 },
    { productId: 'perro', quantity: 1 },
  ];
  const deliveryData = { orderType: 'DELIVERY', customerName: 'Ronaldo', deliveryAddress: 'calle 30 carrera 45 apt 304', paymentMethod: 'CASH' };

  it('adición: "si por favor" al resumen con la IA sin productos ni adición → se suma al #02; "gracias" no crea otro pedido', async () => {
    const summary = await run('la hamburguesa', {
      intent: 'ORDER',
      items: [{ productId: 'burger', quantity: 1 }],
      addToPreviousOrder: true,
      readyToConfirm: true,
      responseToUser: '¡Claro que sí! 😋',
      ...deliveryData,
    });
    expect(summary).toContain('➕ *Agregar a tu pedido #02:*');
    expect(summary).toContain('Miami Burger Especial');

    // La IA olvidó el producto y que era una adición (pasó en producción)
    const added = await run('si por favor', { intent: 'ORDER', items: [], responseToUser: '¡Listo!', ...deliveryData });
    expect(prisma.order.update).toHaveBeenCalledTimes(1);
    expect(prisma.order.update.mock.calls[0][0]).toMatchObject({ where: { id: 'o-02' } });
    expect(prisma.order.create).not.toHaveBeenCalled();
    expect(added).toContain('#02');

    // "gracias": la IA marca una confirmación con el carrito viejo (así nació el #03)
    const thanks = await run('gracias', {
      intent: 'ORDER',
      items: OLD_CART,
      readyToConfirm: true,
      customerConfirmed: true,
      responseToUser: '¡Con mucho gusto, Ronaldo! 😋',
      ...deliveryData,
    });
    expect(prisma.order.create).not.toHaveBeenCalled();
    expect(prisma.order.update).toHaveBeenCalledTimes(1);
    expect(thanks).toBe('¡Con mucho gusto, Ronaldo! 😋');
  });

  it('"agrégala a mi pedido" con la IA sin el producto: pregunta cuál agregar al #02 (no "¿qué productos quieres pedir?")', async () => {
    const sent = await run('me gusta damela agregala a mi pedido', {
      intent: 'ORDER',
      items: [],
      addToPreviousOrder: true,
      readyToConfirm: true,
      responseToUser: 'Te dejo el resumen 🙌',
      ...deliveryData,
    });
    expect(sent).toBe('¿Qué producto quieres agregar a tu pedido #02? 😊');
    expect(prisma.order.update).not.toHaveBeenCalled();
    expect(prisma.order.create).not.toHaveBeenCalled();
  });

  it('confirmación sin resumen pendiente y la IA dice "registrado" sin pedido reciente: se muestra el resumen, no se registra', async () => {
    prisma.order.findFirst.mockImplementation(({ where }: any = {}) => (where?.paymentReference === null ? Promise.resolve(null) : Promise.resolve(null)));
    history = [{ role: 'model', message: '¿A nombre de quién lo enviamos?', createdAt: new Date() }];
    const sent = await run('si', {
      intent: 'ORDER',
      items: OLD_CART,
      readyToConfirm: true,
      customerConfirmed: true,
      responseToUser: '¡Pedido registrado con éxito!',
      ...deliveryData,
    });
    expect(prisma.order.create).not.toHaveBeenCalled();
    expect(sent).not.toContain('registrado');
    expect(sent).toContain('¿Confirmas?');
  });

  it('pedido nuevo: "si perfecto" registra lo que mostró el resumen aunque la IA devuelva otro carrito', async () => {
    prisma.order.findFirst.mockImplementation(() => Promise.resolve(null));
    history = [];
    const summary = await run('ronaldo, calle 30, efectivo', {
      intent: 'ORDER',
      items: OLD_CART,
      readyToConfirm: true,
      responseToUser: '¡Perfecto! Te dejo el resumen 🙌',
      ...deliveryData,
    });
    expect(summary).toContain('¿Confirmas?');
    const done = await run('si perfecto', {
      intent: 'ORDER',
      items: [{ productId: 'burger', quantity: 3 }],
      readyToConfirm: true,
      customerConfirmed: true,
      responseToUser: '¡Listo! Te dejo el resumen',
    });
    expect(prisma.order.create).toHaveBeenCalledTimes(1);
    expect(prisma.order.create.mock.calls[0][0].data.items.create).toEqual([
      expect.objectContaining({ menuItemId: 'salchi', quantity: 1 }),
      expect.objectContaining({ menuItemId: 'perro', quantity: 1 }),
    ]);
    // Sin "Te dejo el resumen" de la IA junto al registro
    expect(done).not.toContain('Te dejo el resumen');
    expect(done).toContain('✅');
  });
});
