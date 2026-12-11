import { Test, TestingModule } from '@nestjs/testing';
import { MetaWhatsAppService } from './meta-whatsapp.service';
import { PrismaService } from '../prisma/prisma.service';
import { AiService } from '../ai/ai.service';
import { OrdersGateway } from '../orders/orders.gateway';
import { CustomersService } from '../customers/customers.service';
import { buildWaiterSystemPrompt } from './prompts/waiter.prompt';
import { CartMemory, lostCartItems, MISSING_ITEMS_REPLY } from './cart-memory';

const HOUR = 60 * 60 * 1000;

describe('CartMemory', () => {
  let clock: number;
  let memory: CartMemory;
  beforeEach(() => {
    clock = 1_000_000;
    memory = new CartMemory(() => clock);
  });

  it('recupera el último carrito no vacío del mismo chat (copia, no la referencia)', () => {
    const items = [{ productId: 'bandeja', quantity: 1 }];
    memory.remember('r1', '57300', items);
    memory.remember('r1', '57300', []);
    const recalled = memory.recall('r1', '57300');
    expect(recalled).toEqual(items);
    recalled![0].quantity = 9;
    expect(memory.recall('r1', '57300')).toEqual(items);
  });

  it('no mezcla restaurantes ni clientes', () => {
    memory.remember('r1', '57300', [{ productId: 'a', quantity: 1 }]);
    expect(memory.recall('r2', '57300')).toBeNull();
    expect(memory.recall('r1', '57301')).toBeNull();
  });

  it('caduca con la sesión de chat (3 h) y no vale si es anterior a un reinicio de contexto', () => {
    memory.remember('r1', '57300', [{ productId: 'a', quantity: 1 }]);
    expect(memory.recall('r1', '57300', new Date(clock + 1))).toBeNull();
    expect(memory.recall('r1', '57300', new Date(clock - 1))).not.toBeNull();
    clock += 3 * HOUR + 1;
    expect(memory.recall('r1', '57300')).toBeNull();
  });

  it('forget lo descarta (pedido registrado)', () => {
    memory.remember('r1', '57300', [{ productId: 'a', quantity: 1 }]);
    memory.forget('r1', '57300');
    expect(memory.recall('r1', '57300')).toBeNull();
  });

  it('con el tope lleno descarta lo vencido y, si no hay, el más antiguo', () => {
    const small = new CartMemory(() => clock, 3 * HOUR, 2);
    small.remember('r', '1', [{ productId: 'a', quantity: 1 }]);
    small.remember('r', '2', [{ productId: 'a', quantity: 1 }]);
    small.remember('r', '3', [{ productId: 'a', quantity: 1 }]);
    expect(small.recall('r', '1')).toBeNull();
    expect(small.recall('r', '2')).not.toBeNull();
    expect(small.recall('r', '3')).not.toBeNull();
  });
});

describe('lostCartItems', () => {
  const base = {
    intent: 'ORDER',
    items: [],
    addToPreviousOrder: false,
    orderType: 'DELIVERY',
    readyToConfirm: true,
    customerConfirmed: false,
  } as any;

  it('domicilio o recoger listo (o aceptado) con items vacío', () => {
    expect(lostCartItems(base)).toBe(true);
    expect(lostCartItems({ ...base, orderType: 'TAKEAWAY', readyToConfirm: false, customerConfirmed: true })).toBe(true);
  });

  it('no aplica con productos, a una adición, a una reserva ni si aún no está listo', () => {
    expect(lostCartItems({ ...base, items: [{ productId: 'a', quantity: 1 }] })).toBe(false);
    expect(lostCartItems({ ...base, addToPreviousOrder: true })).toBe(false);
    expect(lostCartItems({ ...base, orderType: 'DINE_IN' })).toBe(false);
    expect(lostCartItems({ ...base, readyToConfirm: false })).toBe(false);
    expect(lostCartItems({ ...base, intent: 'QUESTION' })).toBe(false);
  });
});

it('el prompt pide no vaciar items cuando el cliente solo responde datos', () => {
  const prompt = buildWaiterSystemPrompt({ restaurantName: 'Betania', dayPart: 'noche', menu: '-' });
  expect(prompt).toContain('Nunca lo dejes vacío al poner readyToConfirm = true.');
});

describe('Bot · la IA pierde el carrito al dar el pedido por listo', () => {
  const MENU = [
    { id: 'bandeja', name: 'Bandeja Mixta', price: 32800, isAvailable: true, trackStock: false, stockQuantity: null, lowStockThreshold: 3, category: { name: 'Asados' } },
  ];
  let service: MetaWhatsAppService;
  let ai: { parseOrderIntent: jest.Mock };
  let prisma: any;
  let send: jest.SpyInstance;

  beforeEach(async () => {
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
      order: {
        create: jest.fn().mockImplementation(({ data }: any) => Promise.resolve({ id: 'o1', createdAt: new Date(), ...data })),
        count: jest.fn().mockResolvedValue(0),
        findFirst: jest.fn().mockResolvedValue(null),
      },
      autoReply: { findMany: jest.fn().mockResolvedValue([]) },
      chatHistory: { findMany: jest.fn().mockResolvedValue([]), findFirst: jest.fn().mockResolvedValue(null), create: jest.fn() },
      $transaction: jest.fn(),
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
        { provide: OrdersGateway, useValue: { emitNewOrder: jest.fn(), emitStockAlerts: jest.fn() } },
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
                  messages: [{ from: '573009876543', id: `wamid.${Math.random()}`, timestamp: '1700000000', type: 'text', text: { body: 'Ronaldo Jimenez, pago en efectivo' } }],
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

  const delivery = (items: Array<[string, number]>, extra: Record<string, unknown> = {}) => ({
    intent: 'ORDER',
    orderType: 'DELIVERY',
    items: items.map(([productId, quantity]) => ({ productId, quantity })),
    addToPreviousOrder: false,
    deliveryAddress: 'Calle 110 carrera 49 apt 345',
    readyToConfirm: false,
    customerConfirmed: false,
    responseToUser: '¿A nombre de quién registramos el pedido?',
    ...extra,
  });

  it('caso real: eligió la Bandeja Mixta, luego solo dio nombre y pago y la IA devolvió items vacío → sale el resumen con el producto', async () => {
    await run(delivery([['bandeja', 1]]));
    const sent = await run(
      delivery([], {
        customerName: 'Ronaldo Jimenez',
        paymentMethod: 'CASH',
        readyToConfirm: true,
        responseToUser: '¡Perfecto, Ronaldo! Te dejo el resumen 🙌',
      }),
    );
    expect(sent).toContain('¡Perfecto, Ronaldo! Te dejo el resumen 🙌');
    expect(sent).toContain('Bandeja Mixta');
    expect(sent).toContain('¿Confirmas');
    expect(prisma.order.create).not.toHaveBeenCalled();
  });

  it('al aceptar con items vacío registra el carrito recuperado; después ya no se reutiliza', async () => {
    await run(delivery([['bandeja', 2]], { customerName: 'Ana', paymentMethod: 'CASH', readyToConfirm: true }));
    await run(delivery([], { customerName: 'Ana', paymentMethod: 'CASH', customerConfirmed: true, responseToUser: '¡Listo!' }));
    expect(prisma.order.create).toHaveBeenCalledTimes(1);
    expect(prisma.order.create.mock.calls[0][0].data.items.create).toEqual([expect.objectContaining({ menuItemId: 'bandeja', quantity: 2 })]);

    // Un pedido nuevo "listo" sin productos ya no arrastra el carrito registrado
    const sent = await run(delivery([], { customerName: 'Ana', paymentMethod: 'CASH', readyToConfirm: true, responseToUser: 'Te dejo el resumen' }));
    expect(sent).toBe(MISSING_ITEMS_REPLY);
    expect(prisma.order.create).toHaveBeenCalledTimes(1);
  });

  it('listo sin productos y sin carrito previo: pregunta los productos en vez de prometer un resumen vacío', async () => {
    const sent = await run(delivery([], { customerName: 'Ana', paymentMethod: 'CASH', readyToConfirm: true, responseToUser: 'Te dejo el resumen 🙌' }));
    expect(sent).toBe(MISSING_ITEMS_REPLY);
    expect(prisma.order.create).not.toHaveBeenCalled();
  });
});
