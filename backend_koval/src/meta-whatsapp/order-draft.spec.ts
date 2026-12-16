import { Test, TestingModule } from '@nestjs/testing';
import { MetaWhatsAppService } from './meta-whatsapp.service';
import { PrismaService } from '../prisma/prisma.service';
import { AiService } from '../ai/ai.service';
import { OrdersGateway } from '../orders/orders.gateway';
import { CustomersService } from '../customers/customers.service';
import { buildWaiterSystemPrompt, menuHasDrinks } from './prompts/waiter.prompt';
import {
  claimsRegistered,
  fillFromDraft,
  isOrderClosing,
  isPlainAffirmative,
  MISSING_ADDRESS_REPLY,
  MISSING_ITEMS_REPLY,
  MISSING_ORDER_TYPE_REPLY,
  missingOrderDataReply,
  needsMissingDataReply,
  OrderDraftMemory,
} from './order-draft';

const HOUR = 60 * 60 * 1000;
const intent = (extra: Record<string, unknown> = {}) =>
  ({ intent: 'ORDER', items: [], addToPreviousOrder: false, readyToConfirm: false, customerConfirmed: false, responseToUser: '', ...extra }) as any;

describe('OrderDraftMemory', () => {
  let clock: number;
  let memory: OrderDraftMemory;
  beforeEach(() => {
    clock = 1_000_000;
    memory = new OrderDraftMemory(() => clock);
  });

  it('acumula productos y datos de varios turnos; un dato nuevo reemplaza al anterior', () => {
    memory.merge('r1', '57300', intent({ items: [{ productId: 'bandeja', quantity: 1 }] }));
    memory.merge('r1', '57300', intent({ deliveryAddress: 'Calle 1', neighborhood: 'Centro' }));
    memory.merge('r1', '57300', intent({ deliveryAddress: ' Calle 110 # 49 ', customerName: 'Ronaldo', paymentMethod: 'CASH' }));
    expect(memory.merge('r1', '57300', intent())).toEqual({
      items: [{ productId: 'bandeja', quantity: 1 }],
      deliveryAddress: 'Calle 110 # 49',
      neighborhood: 'Centro',
      customerName: 'Ronaldo',
      paymentMethod: 'CASH',
    });
  });

  it('un carrito vacío o una adición no borran el carrito guardado', () => {
    memory.merge('r1', '57300', intent({ items: [{ productId: 'a', quantity: 1 }] }));
    memory.merge('r1', '57300', intent({ items: [{ productId: 'b', quantity: 1 }], addToPreviousOrder: true }));
    expect(memory.merge('r1', '57300', intent()).items).toEqual([{ productId: 'a', quantity: 1 }]);
  });

  it('no mezcla restaurantes ni clientes y no guarda chats sin datos', () => {
    memory.merge('r1', '57300', intent({ customerName: 'Ana' }));
    expect(memory.merge('r2', '57300', intent())).toEqual({ items: [] });
    expect(memory.merge('r1', '57301', intent())).toEqual({ items: [] });
  });

  it('caduca con la sesión (3 h), no vale antes de un reinicio de contexto y forget lo descarta', () => {
    memory.merge('r1', '57300', intent({ customerName: 'Ana' }));
    expect(memory.merge('r1', '57300', intent(), new Date(clock + 1)).customerName).toBeUndefined();
    memory.merge('r1', '57300', intent({ customerName: 'Ana' }));
    clock += 3 * HOUR + 1;
    expect(memory.merge('r1', '57300', intent()).customerName).toBeUndefined();
    memory.merge('r1', '57300', intent({ customerName: 'Ana' }));
    memory.forget('r1', '57300');
    expect(memory.merge('r1', '57300', intent()).customerName).toBeUndefined();
  });

  it('el carrito del pedido ya registrado no revive como borrador; uno distinto sí se guarda', () => {
    const old = [{ productId: 'a', quantity: 1 }, { productId: 'b', quantity: 1 }];
    memory.merge('r1', '57300', intent({ items: old, customerName: 'Ana' }));
    memory.forget('r1', '57300', old);
    // La IA copia el pedido anterior del historial (en otro orden): no cuenta
    expect(memory.merge('r1', '57300', intent({ items: [old[1], old[0]] })).items).toEqual([]);
    expect(memory.merge('r1', '57300', intent({ items: [{ productId: 'a', quantity: 2 }] })).items).toEqual([{ productId: 'a', quantity: 2 }]);
  });

  it('con el tope lleno descarta lo vencido y, si no hay, el de actividad más antigua', () => {
    const small = new OrderDraftMemory(() => clock, 3 * HOUR, 2);
    small.merge('r', '1', intent({ customerName: 'A' }));
    small.merge('r', '2', intent({ customerName: 'B' }));
    small.merge('r', '1', intent()); // el 1 vuelve a tener actividad
    small.merge('r', '3', intent({ customerName: 'C' }));
    expect(small.merge('r', '2', intent()).customerName).toBeUndefined();
    expect(small.merge('r', '1', intent()).customerName).toBe('A');
  });
});

describe('isOrderClosing y fillFromDraft', () => {
  it('cierre: domicilio o recoger listo o aceptado, sin ser adición ni reserva', () => {
    expect(isOrderClosing(intent({ orderType: 'DELIVERY', readyToConfirm: true }))).toBe(true);
    expect(isOrderClosing(intent({ orderType: 'TAKEAWAY', customerConfirmed: true }))).toBe(true);
    expect(isOrderClosing(intent({ orderType: 'DELIVERY' }))).toBe(false);
    expect(isOrderClosing(intent({ orderType: 'DINE_IN', readyToConfirm: true }))).toBe(false);
    expect(isOrderClosing(intent({ orderType: 'DELIVERY', readyToConfirm: true, addToPreviousOrder: true }))).toBe(false);
    expect(isOrderClosing(intent({ intent: 'QUESTION', orderType: 'DELIVERY', readyToConfirm: true }))).toBe(false);
    // Al aceptar, la IA omitió el tipo: vale el del borrador
    expect(isOrderClosing(intent({ customerConfirmed: true }), { items: [], orderType: 'DELIVERY' })).toBe(true);
    expect(isOrderClosing(intent({ customerConfirmed: true }), { items: [] })).toBe(false);
  });

  it('missingOrderDataReply: primero el tipo, luego los productos, luego la dirección', () => {
    const line = [{ menuItemId: 'a', name: 'A', quantity: 1, unitPrice: 1, subtotal: 1 }] as any;
    expect(missingOrderDataReply(intent(), line)).toBe(MISSING_ORDER_TYPE_REPLY);
    expect(missingOrderDataReply(intent({ orderType: 'DELIVERY' }), [])).toBe(MISSING_ITEMS_REPLY);
    expect(missingOrderDataReply(intent({ orderType: 'DELIVERY' }), line)).toBe(MISSING_ADDRESS_REPLY);
  });

  it('completa solo lo vacío y dice qué recuperó', () => {
    const draft = { items: [{ productId: 'a', quantity: 1 }], customerName: 'Ronaldo', deliveryAddress: 'Calle 110', paymentMethod: 'CASH' as const };
    const { ai, restored } = fillFromDraft(intent({ items: [{ productId: 'b', quantity: 2 }], customerName: '  ', paymentMethod: 'TRANSFER' }), draft);
    expect(ai.items).toEqual([{ productId: 'b', quantity: 2 }]);
    expect(ai.customerName).toBe('Ronaldo');
    expect(ai.deliveryAddress).toBe('Calle 110');
    expect(ai.paymentMethod).toBe('TRANSFER');
    expect(restored).toEqual(['customerName', 'deliveryAddress']);
  });
});

describe('needsMissingDataReply', () => {
  it('reemplaza un cierre sin pregunta, un "registrado" o una aceptación; respeta una pregunta de la IA', () => {
    expect(needsMissingDataReply(intent({ readyToConfirm: true, responseToUser: '¡Perfecto! Te dejo el resumen 🙌' }))).toBe(true);
    expect(needsMissingDataReply(intent({ readyToConfirm: true, responseToUser: 'Pedido registrado, ¿algo más?' }))).toBe(true);
    expect(needsMissingDataReply(intent({ customerConfirmed: true, responseToUser: '¿A qué dirección?' }))).toBe(true);
    expect(needsMissingDataReply(intent({ readyToConfirm: true, responseToUser: 'Te recomiendo el Especial Hot Dog Miami 😋 ¿Deseas agregarlo?' }))).toBe(false);
  });
});

describe('isPlainAffirmative y claimsRegistered', () => {
  it('"sí" a secas, con o sin emojis y cortesía', () => {
    for (const text of ['si perfecto', 'Sí', 'dale 👍', 'Listo, ese es mi pedido', 'confirmo por favor', 'ok gracias', 'sí, así está bien']) {
      expect(isPlainAffirmative(text)).toBe(true);
    }
  });

  it('no es un "sí" a secas si cambia algo, pregunta o no acepta nada', () => {
    for (const text of ['si pero sin cebolla', 'sí, agrégale una papa', '¿sí llega rápido?', 'gracias', 'por favor', 'no', '', 'si perfecto pago con transferencia']) {
      expect(isPlainAffirmative(text)).toBe(false);
    }
  });

  it('claimsRegistered detecta "pedido confirmado/registrado" pero no el "¿Confirmas?" del sistema', () => {
    expect(claimsRegistered('¡Listo, Ronaldo! Pedido confirmado. 🙌')).toBe(true);
    expect(claimsRegistered('Pedido registrado con éxito')).toBe(true);
    expect(claimsRegistered('¡Perfecto! Te dejo el resumen 🙌')).toBe(false);
    expect(claimsRegistered('¿Confirmas?')).toBe(false);
  });
});

describe('Bebidas: carta sin bebidas', () => {
  const noDrinks = 'ID: 1 | Categoría: Asados | Nombre: Bandeja Mixta | Precio: 32800\nID: 2 | Categoría: Perros | Nombre: Especial Hot Dog Miami | Precio: 12800 | Descripción: con aguacate';
  const withDrinks = `${noDrinks}\nID: 3 | Categoría: Bebidas | Nombre: Postobón 400 ml | Precio: 4000`;

  it('detecta bebidas por categoría o nombre (sin confundir "aguacate" con agua)', () => {
    expect(menuHasDrinks(noDrinks)).toBe(false);
    expect(menuHasDrinks(withDrinks)).toBe(true);
    expect(menuHasDrinks('ID: 4 | Categoría: Otros | Nombre: Jugo de mora | Precio: 6000')).toBe(true);
    expect(menuHasDrinks('ID: 5 | Categoría: Bebidas | Nombre: Limonada | Precio: 6000 | AGOTADO HOY')).toBe(false);
  });

  it('sin bebidas, el prompt prohíbe preguntarlas e inventar marcas; con bebidas, queda como siempre', () => {
    const rule = 'ESTE LOCAL NO TIENE BEBIDAS DISPONIBLES EN EL INVENTARIO';
    expect(buildWaiterSystemPrompt({ restaurantName: 'TE AMO MIAMI', dayPart: 'noche', menu: noDrinks })).toContain(rule);
    expect(buildWaiterSystemPrompt({ restaurantName: 'TE AMO MIAMI', dayPart: 'noche', menu: withDrinks })).not.toContain(rule);
  });
});

it('el prompt pide no vaciar items cuando el cliente solo responde datos', () => {
  const prompt = buildWaiterSystemPrompt({ restaurantName: 'Betania', dayPart: 'noche', menu: '-' });
  expect(prompt).toContain('Una recomendación no es un pedido.');
  expect(prompt).toContain('items empieza VACÍO: no copies los productos');
  expect(prompt).toContain('Nunca dejes vacíos items, customerName ni deliveryAddress al poner readyToConfirm = true si el cliente ya los dio.');
});

describe('Bot · la IA olvida productos o datos al dar el pedido por listo', () => {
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

  const run = async (aiResult: Record<string, unknown>, body = 'Ronaldo Jimenez, pago en efectivo') => {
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

  it('caso real 2: con el producto, pero la IA olvidó nombre y dirección al cerrar → resumen completo con la dirección', async () => {
    await run(delivery([['bandeja', 1]], { deliveryAddress: undefined }));
    await run(delivery([], { deliveryAddress: 'Calle 110 carrera 49 apt 345', neighborhood: 'Calle 110 carrera 49' }));
    await run(delivery([['bandeja', 1]], { customerName: 'Ronaldo Jimenez', paymentMethod: 'CASH' }));
    const sent = await run(
      delivery([['bandeja', 1]], { deliveryAddress: undefined, paymentMethod: 'CASH', readyToConfirm: true, responseToUser: '¡Perfecto! Te dejo el resumen 🙌' }),
    );
    expect(sent).toContain('Bandeja Mixta');
    expect(sent).toContain('Calle 110 carrera 49 apt 345');
    expect(sent).toContain('¿Confirmas');

    await run(delivery([], { deliveryAddress: undefined, customerConfirmed: true, responseToUser: '¡Listo!' }));
    const data = prisma.order.create.mock.calls[0][0].data;
    expect(data.customerName).toBe('Ronaldo Jimenez');
    expect(data.deliveryAddress).toBe('Calle 110 carrera 49 apt 345');
    expect(data.paymentMethod).toBeDefined();
  });

  it('domicilio listo sin dirección en ningún turno: la pide en vez de prometer un resumen', async () => {
    const sent = await run(delivery([['bandeja', 1]], { deliveryAddress: undefined, paymentMethod: 'CASH', readyToConfirm: true, responseToUser: 'Te dejo el resumen 🙌' }));
    expect(sent).toBe(MISSING_ADDRESS_REPLY);
    expect(prisma.order.create).not.toHaveBeenCalled();
  });

  // El bot ya envió el resumen: el historial termina en "¿Confirmas?"
  const withPendingSummary = () =>
    prisma.chatHistory.findMany.mockResolvedValue([
      { role: 'model', message: '🛵 *Domicilio* a: calle 30 carrera 34 apt 345\n• 1x Bandeja Mixta — $32.800\n\n¿Confirmas?', createdAt: new Date() },
    ]);

  it('caso real 3: "si perfecto" al resumen y la IA no marcó la confirmación → se registra igual (sin "Pedido confirmado" falso)', async () => {
    await run(delivery([['bandeja', 1]], { customerName: 'Ronaldo Jimenez', paymentMethod: 'CASH', readyToConfirm: true }));
    withPendingSummary();
    const sent = await run(
      delivery([], { customerName: 'ronaldo jimenez', paymentMethod: 'CASH', readyToConfirm: true, responseToUser: '¡Listo, Ronaldo! Pedido confirmado. 🙌' }),
      'si perfecto',
    );
    expect(prisma.order.create).toHaveBeenCalledTimes(1);
    expect(prisma.order.create.mock.calls[0][0].data.items.create).toEqual([expect.objectContaining({ menuItemId: 'bandeja', quantity: 1 })]);
    expect(sent).toContain('✅');
  });

  it('caso real 3b: al aceptar, la IA omitió tipo, nombre y dirección → se completan del borrador y se registra', async () => {
    await run(delivery([['bandeja', 1]], { customerName: 'Ronaldo Jimenez', paymentMethod: 'CASH', readyToConfirm: true }));
    withPendingSummary();
    await run(
      { intent: 'ORDER', items: [], addToPreviousOrder: false, reservation: {}, readyToConfirm: true, customerConfirmed: true, responseToUser: '¡Listo, Ronaldo! Pedido registrado con éxito. 🛵' },
      'si perfecto',
    );
    expect(prisma.order.create).toHaveBeenCalledTimes(1);
    const data = prisma.order.create.mock.calls[0][0].data;
    expect(data.orderType).toBe('DELIVERY');
    expect(data.customerName).toBe('Ronaldo Jimenez');
    expect(data.deliveryAddress).toBe('Calle 110 carrera 49 apt 345');
  });

  it('con un resumen pendiente, la IA dice "Pedido confirmado" pero el cliente cambió algo: no se registra y se omite esa frase', async () => {
    await run(delivery([['bandeja', 1]], { customerName: 'Ana', paymentMethod: 'CASH', readyToConfirm: true }));
    withPendingSummary();
    const sent = await run(
      delivery([['bandeja', 2]], { customerName: 'Ana', paymentMethod: 'CASH', readyToConfirm: true, responseToUser: '¡Pedido confirmado!' }),
      'mejor que sean 2',
    );
    expect(prisma.order.create).not.toHaveBeenCalled();
    expect(sent).not.toContain('Pedido confirmado');
    expect(sent).toContain('2x Bandeja Mixta');
    expect(sent).toContain('¿Confirmas');
  });

  it('aceptado sin tipo de pedido en ningún turno: pregunta domicilio o recoger, nunca "pedido registrado"', async () => {
    const sent = await run(
      { intent: 'ORDER', items: [{ productId: 'bandeja', quantity: 1 }], addToPreviousOrder: false, readyToConfirm: true, customerConfirmed: true, responseToUser: 'Pedido registrado con éxito' },
      'si perfecto',
    );
    expect(sent).toBe(MISSING_ORDER_TYPE_REPLY);
    expect(prisma.order.create).not.toHaveBeenCalled();
  });

  it('caso real 4: "¿cuál me recomienda?" con la IA marcando listo por error → se envía su recomendación, no "¿me confirmas la dirección?"', async () => {
    const recommendation = '¡Te recomiendo muchísimo el *Especial Hot Dog Miami*! 😋 ¿Deseas agregarlo a tu pedido?';
    const sent = await run(
      delivery([['bandeja', 1]], { deliveryAddress: undefined, paymentMethod: 'CASH', readyToConfirm: true, responseToUser: recommendation }),
      'cual me recomienda',
    );
    expect(sent).toBe(recommendation);
    expect(prisma.order.create).not.toHaveBeenCalled();
  });

  it('caso real 5: tras registrar, la IA repite el pedido anterior en un chat nuevo → no se revive al cerrar uno nuevo', async () => {
    await run(delivery([['bandeja', 1]], { customerName: 'Ana', paymentMethod: 'CASH', readyToConfirm: true }));
    await run(delivery([], { customerName: 'Ana', paymentMethod: 'CASH', customerConfirmed: true, responseToUser: '¡Listo!' }));
    expect(prisma.order.create).toHaveBeenCalledTimes(1);
    // "hola, ¿están funcionando?": la IA devuelve el carrito viejo
    await run({ intent: 'QUESTION', items: [{ productId: 'bandeja', quantity: 1 }], readyToConfirm: true, responseToUser: '¡Buenas noches! ¿Qué se te antoja?' }, 'hola estan funcionando');
    // Nuevo cierre con items vacío: no se registra el pedido viejo, se preguntan los productos
    const sent = await run(delivery([], { customerName: 'Ana', paymentMethod: 'CASH', readyToConfirm: true, responseToUser: 'Te dejo el resumen 🙌' }));
    expect(sent).toBe(MISSING_ITEMS_REPLY);
    expect(prisma.order.create).toHaveBeenCalledTimes(1);
  });

  it('listo sin productos y sin carrito previo: pregunta los productos en vez de prometer un resumen vacío', async () => {
    const sent = await run(delivery([], { customerName: 'Ana', paymentMethod: 'CASH', readyToConfirm: true, responseToUser: 'Te dejo el resumen 🙌' }));
    expect(sent).toBe(MISSING_ITEMS_REPLY);
    expect(prisma.order.create).not.toHaveBeenCalled();
  });
});
