import { ConflictException, NotFoundException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { Prisma } from '@prisma/client';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { MetaWhatsAppService } from '../meta-whatsapp/meta-whatsapp.service';
import { PrismaService } from '../prisma/prisma.service';
import { AiService } from '../ai/ai.service';
import { OrdersGateway } from '../orders/orders.gateway';
import { CustomersService } from '../customers/customers.service';
import { OrdersService } from '../orders/orders.service';
import { FeedbackService } from './feedback.service';
import { SubmitFeedbackDto } from './dto/feedback.dto';
import {
  DRIVER_SURVEY_ALREADY_HANDLED_REPLY,
  DRIVER_SURVEY_DISABLED_REPLY,
  buildDriverSurveyQuestion,
  newFeedbackToken,
  parseDriverSurveyReply,
  startDriverSurvey,
} from './feedback-flow';

const DRIVER_PHONE = '573109998877';
const CUSTOMER_PHONE = '573001234567';
const flush = () => new Promise((resolve) => setImmediate(resolve));

describe('Encuesta de satisfacción disparada por el domiciliario', () => {
  describe('respuesta del domiciliario', () => {
    it('reconoce SÍ / NO con o sin turno, y el botón de Meta; lo demás no es respuesta', () => {
      for (const text of ['SÍ', 'si', 'Sí ✅', 'si.', ' SI ']) expect(parseDriverSurveyReply(text)).toEqual({ answer: 'YES', dailyNumber: null, feedbackId: null });
      expect(parseDriverSurveyReply('NO')).toEqual({ answer: 'NO', dailyNumber: null, feedbackId: null });
      expect(parseDriverSurveyReply('SI #07')).toMatchObject({ answer: 'YES', dailyNumber: 7 });
      expect(parseDriverSurveyReply('si#12')).toMatchObject({ answer: 'YES', dailyNumber: 12 });
      expect(parseDriverSurveyReply('no 7')).toMatchObject({ answer: 'NO', dailyNumber: 7 });
      expect(parseDriverSurveyReply('Sí pedido 3')).toMatchObject({ answer: 'YES', dailyNumber: 3 });
      expect(parseDriverSurveyReply('survey:yes:fb-1')).toEqual({ answer: 'YES', dailyNumber: null, feedbackId: 'fb-1' });
      expect(parseDriverSurveyReply('survey:no:fb-1')).toMatchObject({ answer: 'NO', feedbackId: 'fb-1' });
      for (const text of ['sí, quiero dos perros', 'no tengo dirección', 'hola', '', 'sisas', undefined]) expect(parseDriverSurveyReply(text)).toBeNull();
    });

    it('pregunta con el turno: botones en Meta; SÍ / NO por texto en Baileys', () => {
      expect(buildDriverSurveyQuestion(7, true)).toBe(
        '📝 Al entregar el pedido *#07*, pregúntale al cliente si desea responder una encuesta corta de satisfacción:',
      );
      expect(buildDriverSurveyQuestion(7, false)).toContain('Responde *SÍ* o *NO*. Si llevas varios pedidos, puedes responder *SI #07* o *NO #07*.');
      expect(newFeedbackToken()).toMatch(/^[\w-]{24}$/);
      expect(newFeedbackToken()).not.toBe(newFeedbackToken());
    });
  });

  describe('al despachar', () => {
    const order = { id: 'order-1', dailyNumber: 7 };
    const driver = (surveyEnabled: boolean, id: string | null = 'drv-1') => ({ id, phone: DRIVER_PHONE, surveyEnabled });
    const build = () => {
      const db: any = { orderFeedback: { create: jest.fn().mockResolvedValue({ id: 'fb-1' }) } };
      const channel = { sendText: jest.fn().mockResolvedValue({}), sendButtons: jest.fn().mockResolvedValue({}) };
      return { db, channel };
    };

    it('exige los DOS interruptores (local y domiciliario) y un domiciliario registrado', async () => {
      for (const [restaurantOn, driverOn, id] of [
        [false, true, 'drv-1'],
        [true, false, 'drv-1'],
        [undefined, true, 'drv-1'],
        [true, true, null],
      ] as const) {
        const { db, channel } = build();
        await expect(
          startDriverSurvey(db, channel, { restaurant: { id: 'rest-1', satisfactionSurveyEnabled: restaurantOn }, order, driver: driver(driverOn, id) }),
        ).resolves.toBe('SKIPPED');
        expect(db.orderFeedback.create).not.toHaveBeenCalled();
        expect(channel.sendText).not.toHaveBeenCalled();
      }
    });

    it('crea la encuesta AWAITING_DRIVER con token y pregunta con botones (Meta) o texto (Baileys)', async () => {
      const meta = build();
      await expect(
        startDriverSurvey(meta.db, meta.channel, { restaurant: { id: 'rest-1', satisfactionSurveyEnabled: true }, order, driver: driver(true) }),
      ).resolves.toBe('SENT');
      expect(meta.db.orderFeedback.create.mock.calls[0][0].data).toMatchObject({ orderId: 'order-1', restaurantId: 'rest-1', driverId: 'drv-1', status: 'AWAITING_DRIVER' });
      expect(meta.db.orderFeedback.create.mock.calls[0][0].data.token).toMatch(/^[\w-]{24}$/);
      expect(meta.channel.sendButtons).toHaveBeenCalledWith(DRIVER_PHONE, buildDriverSurveyQuestion(7, true), [
        { id: 'survey:yes:fb-1', title: 'Sí' },
        { id: 'survey:no:fb-1', title: 'No' },
      ]);

      const baileys = build();
      const { sendText } = baileys.channel;
      await startDriverSurvey(baileys.db, { sendText }, { restaurant: { id: 'rest-1', satisfactionSurveyEnabled: true }, order, driver: driver(true) });
      expect(sendText).toHaveBeenCalledWith(DRIVER_PHONE, buildDriverSurveyQuestion(7, false));
    });

    it('registro único por pedido: si ya existe (P2002) no se vuelve a preguntar', async () => {
      const { db, channel } = build();
      db.orderFeedback.create.mockRejectedValue(new Prisma.PrismaClientKnownRequestError('Unique', { code: 'P2002', clientVersion: '5.22.0' }));
      await expect(
        startDriverSurvey(db, channel, { restaurant: { id: 'rest-1', satisfactionSurveyEnabled: true }, order, driver: driver(true) }),
      ).resolves.toBe('DUPLICATE');
      expect(channel.sendButtons).not.toHaveBeenCalled();
      expect(channel.sendText).not.toHaveBeenCalled();
    });

    it('OrdersService.dispatch: tras la ficha del pedido, la consulta al domiciliario (Baileys = texto)', async () => {
      const prisma: any = {
        order: {
          findUnique: jest.fn().mockResolvedValue({
            id: 'order-1',
            restaurantId: 'rest-1',
            orderType: 'DELIVERY',
            status: 'PREPARING',
            dispatchedAt: null,
            createdAt: new Date(),
          }),
          update: jest.fn().mockImplementation(({ data }: any) =>
            Promise.resolve({
              id: 'order-1',
              restaurantId: 'rest-1',
              customerName: 'Ana',
              customerPhone: CUSTOMER_PHONE,
              deliveryAddress: 'Cra 1',
              notes: null,
              total: 20000,
              paymentStatus: 'PENDING',
              createdAt: new Date(),
              items: [],
              restaurant: { id: 'rest-1', name: 'Betania', satisfactionSurveyEnabled: true, whatsappPhoneId: null, whatsappToken: null },
              ...data,
            }),
          ),
          count: jest.fn().mockResolvedValue(6),
        },
        deliveryDriver: { findFirst: jest.fn().mockResolvedValue({ id: 'drv-1', name: 'Juan', phone: DRIVER_PHONE, vehicleInfo: null, surveyEnabled: true }) },
        orderFeedback: { create: jest.fn().mockResolvedValue({ id: 'fb-1' }) },
      };
      const whatsapp: any = { sendTextMessage: jest.fn().mockResolvedValue({}), sendInteractiveButtons: jest.fn() };
      const service = new OrdersService(prisma, { emitOrderStatusUpdated: jest.fn() } as any, whatsapp, {} as any, {} as any);
      jest.spyOn(service, 'findOne').mockResolvedValue((await prisma.order.findUnique()) as any);
      const metaEnv = { id: process.env.META_PHONE_NUMBER_ID, token: process.env.META_ACCESS_TOKEN };
      delete process.env.META_PHONE_NUMBER_ID;
      delete process.env.META_ACCESS_TOKEN;
      try {
        await service.dispatch('order-1', { driverId: 'drv-1' } as any, { role: 'OWNER', restaurantId: 'rest-1' } as any);
        await flush();
        await flush();
      } finally {
        if (metaEnv.id !== undefined) process.env.META_PHONE_NUMBER_ID = metaEnv.id;
        if (metaEnv.token !== undefined) process.env.META_ACCESS_TOKEN = metaEnv.token;
      }
      const sends = whatsapp.sendTextMessage.mock.calls.map((c: unknown[]) => [c[2], c[3]]);
      expect(sends.map((s: unknown[]) => s[0])).toEqual([CUSTOMER_PHONE, DRIVER_PHONE, DRIVER_PHONE]);
      expect(sends[1][1]).toContain('Domicilio · Betania · Turno #07');
      expect(sends[2][1]).toBe(buildDriverSurveyQuestion(7, false));
      expect(prisma.orderFeedback.create.mock.calls[0][0].data).toMatchObject({ orderId: 'order-1', driverId: 'drv-1' });
      expect(whatsapp.sendInteractiveButtons).not.toHaveBeenCalled();
    });
  });

  describe('webhook: el domiciliario responde (sin IA)', () => {
    let service: MetaWhatsAppService;
    let ai: { parseOrderIntent: jest.Mock; transcribeAudio: jest.Mock };
    let prisma: any;
    let send: jest.SpyInstance;

    const pendingFeedback = (id: string, minutesAgo: number) => ({
      id,
      createdAt: new Date(Date.now() - minutesAgo * 60_000),
      order: { id: `order-${id}`, restaurantId: 'rest-1', createdAt: new Date(Date.now() - minutesAgo * 60_000), customerName: 'Ana María', customerPhone: '3001234567' },
    });

    const build = async (opts: { restaurantOn?: boolean; driverOn?: boolean; driver?: boolean; pending?: unknown[]; updated?: number } = {}) => {
      ai = { parseOrderIntent: jest.fn(), transcribeAudio: jest.fn() };
      prisma = {
        restaurant: {
          findFirst: jest.fn().mockResolvedValue({
            id: 'rest-1',
            name: 'Betania',
            slug: 'betania',
            whatsappVerifyToken: 'tok',
            whatsappPhoneId: '9988776655',
            whatsappToken: 'EAAB',
            satisfactionSurveyEnabled: opts.restaurantOn ?? true,
          }),
        },
        deliveryDriver: {
          findFirst: jest.fn().mockResolvedValue(opts.driver === false ? null : { id: 'drv-1', surveyEnabled: opts.driverOn ?? true }),
        },
        orderFeedback: {
          findMany: jest.fn().mockResolvedValue(opts.pending ?? [pendingFeedback('fb-1', 10)]),
          findFirst: jest.fn().mockResolvedValue(null),
          updateMany: jest.fn().mockResolvedValue({ count: opts.updated ?? 1 }),
          findUnique: jest.fn().mockResolvedValue({ token: 'TOKEN123' }),
        },
        // Turno del día: 6 pedidos antes -> #07
        order: { count: jest.fn().mockResolvedValue(6), findFirst: jest.fn().mockResolvedValue(null) },
        branch: { findMany: jest.fn().mockResolvedValue([]) },
        menuItem: { findMany: jest.fn().mockResolvedValue([]) },
        autoReply: { findMany: jest.fn().mockResolvedValue([]) },
        chatHistory: { findMany: jest.fn().mockResolvedValue([]), findFirst: jest.fn().mockResolvedValue(null), create: jest.fn() },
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
      service = module.get(MetaWhatsAppService);
      send = jest.spyOn(service, 'sendTextMessage').mockResolvedValue({});
    };

    const incoming = (from: string, message: Record<string, unknown>) =>
      service.processIncomingWebhook(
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
                    messages: [{ from, id: `wamid.${Math.random()}`, timestamp: '1700000000', ...message }],
                  },
                  field: 'messages',
                },
              ],
            },
          ],
        } as any,
        'tok',
      );
    const text = (from: string, body: string) => incoming(from, { type: 'text', text: { body } });
    const sent = () => send.mock.calls.map((c: unknown[]) => ({ to: c[2], text: c[3] as string }));

    it('SÍ: SENT_TO_CUSTOMER, el CLIENTE recibe su enlace único y el domiciliario la confirmación; sin Gemini', async () => {
      await build();
      await text(DRIVER_PHONE, 'Sí');
      expect(ai.parseOrderIntent).not.toHaveBeenCalled();
      expect(prisma.deliveryDriver.findFirst).toHaveBeenCalledWith({ where: { restaurantId: 'rest-1', phone: DRIVER_PHONE }, select: { id: true, surveyEnabled: true } });
      expect(prisma.orderFeedback.updateMany).toHaveBeenCalledWith({ where: { id: 'fb-1', status: 'AWAITING_DRIVER' }, data: { status: 'SENT_TO_CUSTOMER' } });
      const [toCustomer, toDriver] = sent();
      expect(toCustomer.to).toBe(CUSTOMER_PHONE);
      expect(toCustomer.text).toContain('¡Hola Ana! 🙌 Gracias por tu pedido #07 de Betania.');
      expect(toCustomer.text).toMatch(/\/feedback\/TOKEN123$/);
      expect(toDriver).toEqual({ to: DRIVER_PHONE, text: 'Listo, ya enviamos la encuesta al cliente del pedido #07 ✅' });
      // El enlace queda en el chat del cliente (Inbox), no en el del domiciliario
      expect(prisma.chatHistory.create.mock.calls.map(([args]: any) => args.data.customerPhone)).toEqual([CUSTOMER_PHONE]);
    });

    it('NO: DECLINED_BY_CUSTOMER y no se molesta al cliente', async () => {
      await build();
      await text(DRIVER_PHONE, 'no');
      expect(prisma.orderFeedback.updateMany.mock.calls[0][0].data).toEqual({ status: 'DECLINED_BY_CUSTOMER' });
      expect(sent()).toEqual([{ to: DRIVER_PHONE, text: 'Entendido, no le enviamos la encuesta al cliente del pedido #07 👍' }]);
      expect(ai.parseOrderIntent).not.toHaveBeenCalled();
    });

    it('botón de Meta "Sí": va a esa encuesta exacta', async () => {
      await build({ pending: [pendingFeedback('fb-2', 5), pendingFeedback('fb-1', 30)] });
      await incoming(DRIVER_PHONE, { type: 'interactive', interactive: { type: 'button_reply', button_reply: { id: 'survey:yes:fb-1', title: 'Sí' } } });
      expect(prisma.orderFeedback.updateMany.mock.calls[0][0].where.id).toBe('fb-1');
      expect(ai.parseOrderIntent).not.toHaveBeenCalled();
    });

    it('varios en ruta: "SI #07" elige ese pedido; sin número, el más reciente; un turno sin encuesta se le dice', async () => {
      // fb-2 (reciente) es #08; fb-1 es #07
      await build({ pending: [pendingFeedback('fb-2', 5), pendingFeedback('fb-1', 30)] });
      prisma.order.count.mockImplementation(({ where }: any) => Promise.resolve(where.createdAt.lt.getTime() > Date.now() - 10 * 60_000 ? 7 : 6));
      await text(DRIVER_PHONE, 'SI #07');
      expect(prisma.orderFeedback.updateMany.mock.calls[0][0].where.id).toBe('fb-1');

      await text(DRIVER_PHONE, 'si');
      expect(prisma.orderFeedback.updateMany.mock.calls[1][0].where.id).toBe('fb-2');

      send.mockClear();
      await text(DRIVER_PHONE, 'si #15');
      expect(sent()).toEqual([{ to: DRIVER_PHONE, text: 'No encontré una encuesta pendiente del pedido #15. Tienes pendientes: #08, #07.' }]);
      expect(prisma.orderFeedback.updateMany).toHaveBeenCalledTimes(2);
    });

    it('respeta los dos interruptores también al responder', async () => {
      for (const opts of [{ restaurantOn: false }, { driverOn: false }]) {
        await build(opts);
        await text(DRIVER_PHONE, 'sí');
        expect(sent()).toEqual([{ to: DRIVER_PHONE, text: DRIVER_SURVEY_DISABLED_REPLY }]);
        expect(prisma.orderFeedback.updateMany).not.toHaveBeenCalled();
        expect(ai.parseOrderIntent).not.toHaveBeenCalled();
      }
    });

    it('bloqueo de doble envío: si otra respuesta ya la gestionó, no se manda otra encuesta', async () => {
      await build({ updated: 0 });
      await text(DRIVER_PHONE, 'sí');
      expect(sent()).toEqual([{ to: DRIVER_PHONE, text: DRIVER_SURVEY_ALREADY_HANDLED_REPLY }]);
      expect(prisma.orderFeedback.findUnique).not.toHaveBeenCalled();
    });

    it('anti-manipulación: un "sí" de un número que no es domiciliario sigue el flujo normal (no toca encuestas)', async () => {
      await build({ driver: false });
      ai.parseOrderIntent.mockResolvedValue({ intent: 'QUESTION', items: [], responseToUser: '¿Qué te gustaría pedir?' });
      await text(CUSTOMER_PHONE, 'sí');
      expect(prisma.orderFeedback.findMany).not.toHaveBeenCalled();
      expect(prisma.orderFeedback.updateMany).not.toHaveBeenCalled();
      expect(ai.parseOrderIntent).toHaveBeenCalled();
    });

    it('un mensaje normal del domiciliario (no sí/no) no se intercepta ni consulta encuestas', async () => {
      await build();
      ai.parseOrderIntent.mockResolvedValue({ intent: 'QUESTION', items: [], responseToUser: 'Claro' });
      await text(DRIVER_PHONE, 'Voy llegando a la dirección');
      expect(prisma.deliveryDriver.findFirst).not.toHaveBeenCalled();
      expect(ai.parseOrderIntent).toHaveBeenCalled();
    });
  });

  describe('enlace público y métricas', () => {
    const row = (status: string, extra: Record<string, unknown> = {}) => ({
      id: 'fb-1',
      status,
      rating: null,
      restaurant: { name: 'Betania', slug: 'betania', logoUrl: null },
      order: { id: 'order-1', restaurantId: 'rest-1', createdAt: new Date(), customerName: 'Ana María' },
      ...extra,
    });
    const build = (status: string, count = 1) => {
      const prisma: any = {
        orderFeedback: {
          findUnique: jest.fn().mockResolvedValue(status ? row(status) : null),
          updateMany: jest.fn().mockResolvedValue({ count }),
        },
        order: { count: jest.fn().mockResolvedValue(6) },
      };
      return { prisma, service: new FeedbackService(prisma) };
    };

    it('GET: solo con la encuesta enviada al cliente (nunca mientras espera al domiciliario o si dijo NO)', async () => {
      await expect(build('SENT_TO_CUSTOMER').service.get('TOKEN')).resolves.toEqual({
        restaurant: { name: 'Betania', slug: 'betania', logoUrl: null },
        dailyNumber: 7,
        customerFirstName: 'Ana',
        completed: false,
        rating: null,
      });
      for (const status of ['AWAITING_DRIVER', 'DECLINED_BY_CUSTOMER', '']) {
        await expect(build(status).service.get('TOKEN')).rejects.toBeInstanceOf(NotFoundException);
      }
    });

    it('POST: guarda estrellas y comentario una sola vez (atómico); la segunda respuesta da 409', async () => {
      const { prisma, service } = build('SENT_TO_CUSTOMER');
      await expect(service.submit('TOKEN', { rating: 5, comment: ' ¡Todo delicioso! ' })).resolves.toEqual({ completed: true, rating: 5 });
      const call = prisma.orderFeedback.updateMany.mock.calls[0][0];
      expect(call.where).toEqual({ id: 'fb-1', status: 'SENT_TO_CUSTOMER' });
      expect(call.data).toMatchObject({ status: 'COMPLETED', rating: 5, comment: '¡Todo delicioso!' });
      expect(call.data.completedAt).toBeInstanceOf(Date);

      await expect(build('COMPLETED').service.submit('TOKEN', { rating: 1 })).rejects.toBeInstanceOf(ConflictException);
      // Dos envíos simultáneos: el segundo no actualiza nada
      await expect(build('SENT_TO_CUSTOMER', 0).service.submit('TOKEN', { rating: 4 })).rejects.toBeInstanceOf(ConflictException);
    });

    it('DTO: de 1 a 5 estrellas y comentario de hasta 500', () => {
      const errors = (value: Record<string, unknown>) => validateSync(plainToInstance(SubmitFeedbackDto, value)).map((e) => e.property);
      expect(errors({ rating: 5 })).toEqual([]);
      expect(errors({ rating: 0 })).toEqual(['rating']);
      expect(errors({ rating: 6, comment: 'x'.repeat(501) })).toEqual(['rating', 'comment']);
    });

    it('resumen del Dashboard: promedio, distribución, tasa de respuesta y últimos comentarios', async () => {
      const prisma: any = {
        orderFeedback: {
          aggregate: jest.fn().mockResolvedValue({ _avg: { rating: 4.333 }, _count: { _all: 3 } }),
          groupBy: jest.fn().mockResolvedValue([{ rating: 5, _count: { _all: 2 } }, { rating: 3, _count: { _all: 1 } }]),
          findMany: jest.fn().mockResolvedValue([{ id: 'fb-1', rating: 5, comment: 'Excelente', completedAt: new Date(), order: { customerName: 'Ana María' } }]),
          count: jest.fn().mockResolvedValue(4),
        },
      };
      const summary = await new FeedbackService(prisma).summary('rest-1', '7');
      expect(summary).toMatchObject({ days: 7, average: 4.3, count: 3, sent: 4, responseRate: 75 });
      expect(summary.distribution).toEqual([
        { rating: 1, count: 0 },
        { rating: 2, count: 0 },
        { rating: 3, count: 1 },
        { rating: 4, count: 0 },
        { rating: 5, count: 2 },
      ]);
      expect(summary.recent[0]).toMatchObject({ rating: 5, comment: 'Excelente', customerFirstName: 'Ana' });
      expect(prisma.orderFeedback.aggregate.mock.calls[0][0].where).toMatchObject({ restaurantId: 'rest-1', status: 'COMPLETED' });
    });
  });
});
