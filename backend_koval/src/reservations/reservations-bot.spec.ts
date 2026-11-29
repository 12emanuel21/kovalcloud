import { Test, TestingModule } from '@nestjs/testing';
import { MetaWhatsAppService } from '../meta-whatsapp/meta-whatsapp.service';
import { PrismaService } from '../prisma/prisma.service';
import { AiService } from '../ai/ai.service';
import { OrdersGateway } from '../orders/orders.gateway';
import { CustomersService } from '../customers/customers.service';
import { RESERVATIONS_DISABLED_REPLY } from './bot-reservations';

/** Mañana a las 8:00 p. m. (hora del local), siempre en el futuro y dentro del horario */
const tomorrow = new Date(Date.now() + 86_400_000).toLocaleDateString('en-CA', { timeZone: 'America/Bogota' });

describe('Bot · reservas de mesa', () => {
  let service: MetaWhatsAppService;
  let ai: { parseOrderIntent: jest.Mock };
  let prisma: any;
  let gateway: { emitReservationUpdated: jest.Mock; emitNewOrder: jest.Mock };
  let send: jest.SpyInstance;

  const build = async (restaurantExtra: Record<string, unknown>) => {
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
          businessHours: null,
          ...restaurantExtra,
        }),
      },
      branch: { findMany: jest.fn().mockResolvedValue([]) },
      menuItem: { findMany: jest.fn().mockResolvedValue([{ id: 'item-1', name: 'Perro', price: 20000, isAvailable: true }]) },
      order: { create: jest.fn(), count: jest.fn().mockResolvedValue(0), findFirst: jest.fn().mockResolvedValue(null) },
      autoReply: { findMany: jest.fn().mockResolvedValue([]) },
      chatHistory: { findMany: jest.fn().mockResolvedValue([]), findFirst: jest.fn().mockResolvedValue(null), create: jest.fn() },
      restaurantTable: {
        findMany: jest.fn().mockResolvedValue([
          { id: 't2', number: '2', seats: 2, label: 'Pareja', isActive: true, branchId: null },
          { id: 't6', number: '6', seats: 6, label: 'Familiar', isActive: true, branchId: null },
        ]),
      },
      reservation: {
        findMany: jest.fn().mockResolvedValue([]),
        create: jest.fn().mockImplementation(({ data }: any) => Promise.resolve({ id: 'res-1', ...data })),
      },
    };
    gateway = { emitReservationUpdated: jest.fn(), emitNewOrder: jest.fn() };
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
        { provide: OrdersGateway, useValue: gateway },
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
  const reservation = (extra: Record<string, unknown> = {}) => ({
    intent: 'RESERVATION',
    orderType: 'DINE_IN',
    items: [],
    customerName: 'Ana',
    reservation: { people: 6, time: '8:00 pm', date: tomorrow },
    readyToConfirm: true,
    customerConfirmed: true,
    responseToUser: 'Listo.',
    ...extra,
  });

  it('la IA recibe las mesas activas con sus sillas y el modo', async () => {
    await build({ reservationsEnabled: true, reservationMode: 'AUTO' });
    await run('quiero reservar', { intent: 'QUESTION', items: [], responseToUser: '¿Para cuántas personas?' });
    expect(ai.parseOrderIntent.mock.calls[0][4]).toEqual({
      reservations: {
        enabled: true,
        mode: 'AUTO',
        tables: [
          { id: 't2', number: '2', seats: 2, label: 'Pareja', isActive: true, branchId: null },
          { id: 't6', number: '6', seats: 6, label: 'Familiar', isActive: true, branchId: null },
        ],
        todayLabel: expect.any(String),
      },
    });
  });

  it('AUTO: el grupo de 6 queda confirmado en la mesa de 6 y avisa al panel', async () => {
    await build({ reservationsEnabled: true, reservationMode: 'AUTO' });
    const sent = await run('sí', reservation());
    expect(prisma.reservation.create.mock.calls[0][0].data).toMatchObject({ status: 'CONFIRMED', tableId: 't6', partySize: 6, customerName: 'Ana' });
    expect(sent).toContain('quedó *confirmada*');
    expect(sent).toContain('la mesa 6');
    expect(gateway.emitReservationUpdated).toHaveBeenCalledWith('rest-1', expect.objectContaining({ status: 'CONFIRMED' }));
    // Ya no se crea un pedido DINE_IN por la reserva
    expect(prisma.order.create).not.toHaveBeenCalled();
  });

  it('MANUAL: queda por confirmar', async () => {
    await build({ reservationsEnabled: true, reservationMode: 'MANUAL' });
    const sent = await run('sí', reservation({ reservation: { people: 2, time: '8:00 pm', date: tomorrow } }));
    expect(prisma.reservation.create.mock.calls[0][0].data).toMatchObject({ status: 'PENDING', tableId: 't2' });
    expect(sent).toContain('Queda *por confirmar*');
  });

  it('antes de aceptar: resumen con la mesa sugerida, sin crear nada', async () => {
    await build({ reservationsEnabled: true, reservationMode: 'AUTO' });
    const sent = await run('para 6 mañana a las 8', reservation({ customerConfirmed: false }));
    expect(sent).toContain('Mesa sugerida: 6 (6 sillas)');
    expect(sent).toContain('¿Confirmas?');
    expect(prisma.reservation.create).not.toHaveBeenCalled();
  });

  it('reservas apagadas: no se toma la reserva ni se crea un pedido', async () => {
    await build({ reservationsEnabled: false });
    const sent = await run('sí', reservation());
    expect(sent).toBe(RESERVATIONS_DISABLED_REPLY);
    expect(prisma.reservation.create).not.toHaveBeenCalled();
    expect(prisma.order.create).not.toHaveBeenCalled();
    expect(prisma.restaurantTable.findMany).not.toHaveBeenCalled();
  });

  it('saludo "hola": ofrece reservar solo si están activas', async () => {
    await build({ reservationsEnabled: true });
    expect(await run('hola')).toContain('También puedes escribirme para reservar una mesa.');
    await build({ reservationsEnabled: false });
    expect(await run('hola')).not.toContain('reservar una mesa');
    expect(ai.parseOrderIntent).not.toHaveBeenCalled();
  });
});
