import { BadRequestException, ConflictException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { buildDepositLines, buildPreOrder, depositFor, formatPreOrderLines, groupPreOrder, readPreOrderItems } from './reservation-preorder';
import { PublicReservationsService, buildWebReservationMessage } from './public-reservations.service';
import { ReservationsService } from './reservations.service';
import { handleBotReservation } from './bot-reservations';
import { CreatePublicReservationDto } from './dto/public-reservation.dto';
import { localDateOf } from './reservation-engine';

const PERRO = '11111111-1111-4111-8111-111111111111';
const SALCHI = '22222222-2222-4222-8222-222222222222';
const GASEOSA = '33333333-3333-4333-8333-333333333333';
const AGOTADO = '44444444-4444-4444-8444-444444444444';
const MENU = [
  { id: PERRO, name: 'Perro Express', price: 12000, isAvailable: true, deletedAt: null },
  { id: SALCHI, name: 'Salchipapa familiar', price: 38000, isAvailable: true, deletedAt: null },
  { id: GASEOSA, name: 'Gaseosa', price: 4500.4, isAvailable: true, deletedAt: null },
  { id: AGOTADO, name: 'Costilla', price: 30000, isAvailable: false, deletedAt: null },
];
const TABLE_ID = '55555555-5555-4555-8555-555555555555';
const tomorrow = localDateOf(new Date(Date.now() + 86_400_000));

describe('Reservas con platos por puesto y adelanto', () => {
  describe('subtotal y % de adelanto', () => {
    it('por puesto y para compartir: precios SIEMPRE del menú', () => {
      const { items, subtotal } = buildPreOrder(
        {
          shared: [{ menuItemId: SALCHI, quantity: 1 }],
          seats: [
            { seatNumber: 1, guestName: ' Juan ', menuItemId: PERRO },
            { seatNumber: 2, guestName: 'Carlos', menuItemId: PERRO, quantity: 2, notes: 'sin cebolla' },
            { seatNumber: 2, guestName: 'Carlos', menuItemId: GASEOSA },
          ],
          // Un precio enviado por el cliente se ignora (no es parte del contrato)
        } as any,
        MENU,
        { seats: 4 },
      );
      expect(items).toEqual([
        { menuItemId: SALCHI, name: 'Salchipapa familiar', quantity: 1, unitPrice: 38000 },
        { seatNumber: 1, guestName: 'Juan', menuItemId: PERRO, name: 'Perro Express', quantity: 1, unitPrice: 12000 },
        { seatNumber: 2, guestName: 'Carlos', menuItemId: PERRO, name: 'Perro Express', quantity: 2, unitPrice: 12000, notes: 'sin cebolla' },
        { seatNumber: 2, guestName: 'Carlos', menuItemId: GASEOSA, name: 'Gaseosa', quantity: 1, unitPrice: 4500 },
      ]);
      // 38.000 + 12.000 + 24.000 + 4.500
      expect(subtotal).toBe(78500);
      expect(depositFor(subtotal, 50)).toEqual({ depositAmount: 39250, depositStatus: 'PENDING' });
      expect(depositFor(subtotal, 30)).toEqual({ depositAmount: 23550, depositStatus: 'PENDING' });
    });

    it('sin platos o sin porcentaje: no hay adelanto', () => {
      expect(buildPreOrder(undefined, MENU, { seats: 4 })).toEqual({ items: [], subtotal: 0 });
      expect(depositFor(0, 50)).toEqual({ depositAmount: 0, depositStatus: 'NOT_REQUIRED' });
      expect(depositFor(78500, 0)).toEqual({ depositAmount: 0, depositStatus: 'NOT_REQUIRED' });
      expect(depositFor(10001, 33)).toEqual({ depositAmount: 3300, depositStatus: 'PENDING' });
      expect(depositFor(1000, 150)).toEqual({ depositAmount: 1000, depositStatus: 'PENDING' });
      expect(buildDepositLines({ subtotal: 0, depositAmount: 0, depositPercent: 50 })).toEqual([]);
      expect(buildDepositLines({ subtotal: 20000, depositAmount: 0, depositPercent: 0 })).toEqual([
        'Subtotal de la comida: *$20.000*',
        'La comida se paga en el local.',
      ]);
    });

    it('rechaza platos agotados, de otro local, puestos inexistentes y cantidades inválidas', () => {
      expect(() => buildPreOrder({ shared: [{ menuItemId: AGOTADO }] }, MENU, { seats: 4 })).toThrow('ya no está disponible: Costilla');
      expect(() => buildPreOrder({ shared: [{ menuItemId: 'otro-local' }] }, MENU, { seats: 4 })).toThrow(BadRequestException);
      expect(() => buildPreOrder({ seats: [{ seatNumber: 5, menuItemId: PERRO }] }, MENU, { seats: 4 })).toThrow('El puesto 5 no existe');
      expect(() => buildPreOrder({ shared: [{ menuItemId: PERRO, quantity: 0 }] }, MENU, { seats: 4 })).toThrow('entre 1 y 20');
    });

    it('agrupa por compartir y por puesto (panel y WhatsApp)', () => {
      const { items } = buildPreOrder(
        { shared: [{ menuItemId: SALCHI }], seats: [{ seatNumber: 2, guestName: 'Carlos', menuItemId: GASEOSA }, { seatNumber: 1, guestName: 'Juan', menuItemId: PERRO }] },
        MENU,
        { seats: 4 },
      );
      expect(groupPreOrder(items).map((g) => g.label)).toEqual(['Para compartir', 'Puesto 1 · Juan', 'Puesto 2 · Carlos']);
      expect(formatPreOrderLines(items)).toEqual([
        '🍽️ *Para compartir*',
        '• 1x Salchipapa familiar — $38.000',
        '👤 *Puesto 1 · Juan*',
        '• 1x Perro Express — $12.000',
        '👤 *Puesto 2 · Carlos*',
        '• 1x Gaseosa — $4.500',
      ]);
      expect(readPreOrderItems(items)).toHaveLength(3);
      expect(readPreOrderItems(null)).toEqual([]);
      expect(readPreOrderItems([{ foo: 1 }])).toEqual([]);
    });
  });

  describe('POST /public/menu/:slug/reservations', () => {
    const restaurant = (extra: Record<string, unknown> = {}) => ({
      id: 'rest-1',
      name: 'Betania',
      slug: 'betania',
      logoUrl: null,
      reservationsEnabled: true,
      reservationMode: 'MANUAL',
      reservationDepositPercent: 50,
      businessHours: null,
      paymentDetails: 'Nequi 300 123 4567',
      whatsappPhoneId: 'pid',
      whatsappToken: 'tok',
      ...extra,
    });
    const build = (extra: Record<string, unknown> = {}, tables = [{ id: TABLE_ID, number: '5', seats: 4, label: null, isActive: true, branchId: null }]) => {
      const prisma: any = {
        restaurant: { findUnique: jest.fn().mockResolvedValue(restaurant(extra)) },
        branch: { findMany: jest.fn().mockResolvedValue([]) },
        restaurantTable: { findMany: jest.fn().mockResolvedValue(tables) },
        reservation: {
          findMany: jest.fn().mockResolvedValue([]),
          findFirst: jest.fn().mockResolvedValue(null),
          create: jest.fn().mockImplementation(({ data }: any) => Promise.resolve({ id: 'res-1', ...data })),
        },
        menuItem: { findMany: jest.fn().mockResolvedValue(MENU) },
      };
      const orders: any = { notifyCustomer: jest.fn().mockResolvedValue(undefined) };
      const gateway: any = { emitReservationUpdated: jest.fn() };
      const whatsapp: any = { recordBotMessage: jest.fn().mockResolvedValue(undefined) };
      return { prisma, orders, gateway, whatsapp, service: new PublicReservationsService(prisma, orders, gateway, whatsapp) };
    };
    const body = (extra: Record<string, unknown> = {}) =>
      ({
        customerName: 'Ana',
        customerPhone: '300 123 4567',
        partySize: 2,
        date: tomorrow,
        time: '20:00',
        tableId: TABLE_ID,
        preOrder: {
          shared: [{ menuItemId: SALCHI }],
          seats: [
            { seatNumber: 1, guestName: 'Juan', menuItemId: PERRO },
            { seatNumber: 2, guestName: 'Carlos', menuItemId: GASEOSA },
          ],
        },
        ...extra,
      }) as any;

    it('con platos y 50 %: adelanto PENDIENTE calculado con precios del menú; WhatsApp con mesa, platos por persona, subtotal, adelanto y medios de pago', async () => {
      const { prisma, orders, gateway, service } = build();
      const result = await service.create('betania', body());
      const data = prisma.reservation.create.mock.calls[0][0].data;
      expect(data).toMatchObject({
        restaurantId: 'rest-1',
        tableId: TABLE_ID,
        customerPhone: '573001234567',
        status: 'PENDING',
        channel: 'WEB',
        preOrderSubtotal: 54500,
        depositAmount: 27250,
        depositStatus: 'PENDING',
      });
      expect(data.preOrderItems).toHaveLength(3);
      // Solo se consultan productos del local
      expect(prisma.menuItem.findMany.mock.calls[0][0].where).toEqual({ id: { in: [SALCHI, PERRO, GASEOSA] }, restaurantId: 'rest-1' });
      expect(gateway.emitReservationUpdated).toHaveBeenCalledWith('rest-1', expect.objectContaining({ id: 'res-1' }));
      expect(result).toMatchObject({ depositAmount: 27250, depositStatus: 'PENDING', paymentDetails: 'Nequi 300 123 4567' });

      const [target, message] = orders.notifyCustomer.mock.calls[0];
      expect(target).toMatchObject({ restaurantId: 'rest-1', customerPhone: '573001234567' });
      expect(message).toContain('Queda *por confirmar*');
      expect(message).toContain('🪑 Mesa 5 (4 puestos)');
      expect(message).toContain('👤 *Puesto 1 · Juan*\n• 1x Perro Express — $12.000');
      expect(message).toContain('Subtotal de la comida: *$54.500*');
      expect(message).toContain('Adelanto requerido (50 %): *$27.250*');
      expect(message).toContain('Medios de pago:*\nNequi 300 123 4567');
      expect(result.message).toBe(message);
    });

    it('sin platos: sin adelanto; AUTO con mesa libre la confirma', async () => {
      const { prisma, service } = build({ reservationMode: 'AUTO' });
      const result = await service.create('betania', body({ preOrder: undefined }));
      expect(prisma.reservation.create.mock.calls[0][0].data).toMatchObject({
        status: 'CONFIRMED',
        preOrderSubtotal: 0,
        depositAmount: 0,
        depositStatus: 'NOT_REQUIRED',
      });
      expect(prisma.reservation.create.mock.calls[0][0].data.preOrderItems).toBeUndefined();
      expect(prisma.menuItem.findMany).not.toHaveBeenCalled();
      expect(result.message).toContain('quedó *confirmada*');
      expect(result.message).not.toContain('Adelanto');
    });

    it('mesa ocupada, sede faltante, hora pasada, duplicado o reservas apagadas: no se crea', async () => {
      let ctx = build();
      ctx.prisma.reservation.findMany.mockResolvedValue([{ tableId: TABLE_ID }]);
      await expect(ctx.service.create('betania', body())).rejects.toBeInstanceOf(ConflictException);

      ctx = build();
      ctx.prisma.branch.findMany.mockResolvedValue([
        { id: 'b1', name: 'Centro', address: 'Cra 1', isMain: true },
        { id: 'b2', name: 'Norte', address: 'Cra 2', isMain: false },
      ]);
      await expect(ctx.service.create('betania', body())).rejects.toThrow('Elige la sede');

      ctx = build();
      await expect(ctx.service.create('betania', body({ date: '2020-01-01' }))).rejects.toThrow('ya pasó');

      ctx = build();
      ctx.prisma.reservation.findFirst.mockResolvedValue({ id: 'otra' });
      await expect(ctx.service.create('betania', body())).rejects.toThrow('Ya tienes una reserva');

      ctx = build({ reservationsEnabled: false });
      await expect(ctx.service.create('betania', body())).rejects.toThrow('no está tomando reservas');
      expect(ctx.prisma.reservation.create).not.toHaveBeenCalled();
    });

    it('opciones: mesas libres con sillas suficientes y % de adelanto', async () => {
      const { service } = build({}, [
        { id: 'a', number: '1', seats: 2, label: 'Pareja', isActive: true, branchId: null },
        { id: 'b', number: '5', seats: 4, label: null, isActive: true, branchId: null },
        { id: 'c', number: '6', seats: 6, label: null, isActive: true, branchId: null },
      ] as any);
      const options = await service.options('betania', { date: tomorrow, time: '20:00', partySize: '3' });
      expect(options.depositPercent).toBe(50);
      expect(options.tables.map((t) => t.number)).toEqual(['5', '6']);
      expect((await service.options('betania', {})).tables).toEqual([]);
    });

    it('DTO: valida fecha, hora, personas y líneas del pre-pedido (sin campo de precio)', () => {
      const errors = (value: Record<string, unknown>) => validateSync(plainToInstance(CreatePublicReservationDto, value)).map((e) => e.property);
      expect(errors(body())).toEqual([]);
      expect(errors(body({ date: '29/11/2026', time: '8pm', partySize: 0 }))).toEqual(['partySize', 'date', 'time']);
      expect(errors(body({ preOrder: { seats: [{ seatNumber: 'uno', menuItemId: 'x' }] } }))).toEqual(['preOrder']);
    });

    it('mensaje: confirmada con sede y sin comida', () => {
      const text = buildWebReservationMessage({
        restaurantName: 'Betania',
        status: 'CONFIRMED',
        reservedAt: new Date('2026-12-05T01:00:00Z'),
        partySize: 1,
        table: { number: '2', seats: 2 },
        branchName: 'Centro',
        items: [],
        subtotal: 0,
        depositAmount: 0,
        depositPercent: 50,
      });
      expect(text).toContain('quedó *confirmada*');
      expect(text).toContain('Para 1 persona el');
      expect(text).toContain('📍 Sede Centro');
      expect(text).not.toContain('Subtotal');
    });
  });

  describe('panel: "Marcar adelanto pagado"', () => {
    const build = (depositStatus: string, count = 1) => {
      const row = { id: 'res-1', restaurantId: 'rest-1', customerPhone: '573001234567', depositStatus, depositAmount: 27250, reservedAt: new Date('2026-12-05T01:00:00Z'), table: null };
      const prisma: any = {
        reservation: {
          findFirst: jest.fn().mockResolvedValueOnce(row).mockResolvedValue({ ...row, depositStatus: 'PAID' }),
          updateMany: jest.fn().mockResolvedValue({ count }),
        },
        restaurant: { findUnique: jest.fn().mockResolvedValue({ whatsappPhoneId: 'pid', whatsappToken: 'tok' }) },
      };
      const orders: any = { notifyCustomer: jest.fn() };
      const gateway: any = { emitReservationUpdated: jest.fn() };
      const whatsapp: any = { recordBotMessage: jest.fn() };
      return { prisma, orders, gateway, service: new ReservationsService(prisma, orders, gateway, whatsapp) };
    };

    it('marca PAGADO una sola vez y avisa al cliente', async () => {
      const { prisma, orders, gateway, service } = build('PENDING');
      const updated = await service.markDepositPaid('rest-1', 'res-1');
      expect(prisma.reservation.updateMany).toHaveBeenCalledWith({
        where: { id: 'res-1', restaurantId: 'rest-1', depositStatus: 'PENDING' },
        data: { depositStatus: 'PAID' },
      });
      expect(updated.depositStatus).toBe('PAID');
      expect(orders.notifyCustomer.mock.calls[0][1]).toContain('Recibimos tu adelanto de $27.250');
      expect(gateway.emitReservationUpdated).toHaveBeenCalled();
    });

    it('sin adelanto pendiente o doble clic: 409 y sin aviso', async () => {
      const notRequired = build('NOT_REQUIRED');
      await expect(notRequired.service.markDepositPaid('rest-1', 'res-1')).rejects.toBeInstanceOf(ConflictException);
      const race = build('PENDING', 0);
      await expect(race.service.markDepositPaid('rest-1', 'res-1')).rejects.toBeInstanceOf(ConflictException);
      expect(race.orders.notifyCustomer).not.toHaveBeenCalled();
    });
  });

  describe('bot: pre-pedido anotado por WhatsApp', () => {
    it('con precio del menú queda en preOrderItems con su adelanto y la respuesta trae el valor y los medios de pago', async () => {
      const db: any = {
        restaurantTable: { findMany: jest.fn().mockResolvedValue([{ id: 't4', number: '4', seats: 4, isActive: true, branchId: null }]) },
        reservation: {
          findMany: jest.fn().mockResolvedValue([]),
          create: jest.fn().mockImplementation(({ data }: any) => Promise.resolve({ id: 'res-1', ...data })),
        },
      };
      const input = {
        restaurant: { id: 'rest-1', reservationMode: 'MANUAL', reservationDepositPercent: 30, paymentDetails: 'Nequi 300' },
        customerName: 'Ana',
        customerPhone: '573001234567',
        partySize: 4,
        date: tomorrow,
        time: '8:00 pm',
        preOrder: [{ quantity: 2, name: 'Perro Express', menuItemId: PERRO, unitPrice: 12000 }],
      };
      const summary = await handleBotReservation(db, { ...input, confirmed: false });
      expect(summary).toContain('Subtotal de la comida: *$24.000*');
      expect(summary).toContain('Adelanto requerido (30 %): *$7.200*');
      expect(summary).toContain('¿Confirmas?');

      const reply = await handleBotReservation(db, { ...input, confirmed: true });
      expect(db.reservation.create.mock.calls[0][0].data).toMatchObject({
        preOrderSubtotal: 24000,
        depositAmount: 7200,
        depositStatus: 'PENDING',
        preOrderItems: [{ menuItemId: PERRO, name: 'Perro Express', quantity: 2, unitPrice: 12000 }],
      });
      expect(reply).toContain('Queda *por confirmar*');
      expect(reply).toContain('Nequi 300');
    });
  });
});
