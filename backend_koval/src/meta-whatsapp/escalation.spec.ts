import { Test, TestingModule } from '@nestjs/testing';
import { MetaWhatsAppService } from './meta-whatsapp.service';
import { PrismaService } from '../prisma/prisma.service';
import { AiService } from '../ai/ai.service';
import { OrdersGateway } from '../orders/orders.gateway';
import { CustomersService } from '../customers/customers.service';
import { buildWaiterSystemPrompt } from './prompts/waiter.prompt';
import { BOT_PAUSED_MARKER, attentionMarker } from '../chats/handover';
import {
  COMPLAINT_ESCALATION_REASON,
  PAUSE_AND_ALERT_TAG,
  TOXIC_CLOSE_REPLY,
  TOXIC_ESCALATION_REASON,
  extractPauseAndAlert,
} from './escalation';

/** Frases de las políticas reactivas que nunca deben salir en una conversación normal */
const POLICY_TEXT = /estandarizad|descuento|pol[ií]tica|salubridad|insumos externos|empaque/i;

describe('Protocolo anti-tóxico y reglas reactivas', () => {
  describe('marcador [PAUSE_AND_ALERT]', () => {
    it('se detecta y se quita del texto (también con espacios o minúsculas)', () => {
      expect(extractPauseAndAlert(`${TOXIC_CLOSE_REPLY} ${PAUSE_AND_ALERT_TAG}`)).toEqual({ triggered: true, text: TOXIC_CLOSE_REPLY });
      expect(extractPauseAndAlert(`Hola\n[ pause_and_alert ]`)).toEqual({ triggered: true, text: 'Hola' });
      expect(extractPauseAndAlert('Claro, sin cebolla.')).toEqual({ triggered: false, text: 'Claro, sin cebolla.' });
      expect(extractPauseAndAlert(undefined)).toEqual({ triggered: false, text: '' });
    });
  });

  describe('prompt', () => {
    const prompt = buildWaiterSystemPrompt({ restaurantName: 'Betania', dayPart: 'tarde', menu: '- [item-1] Perro: $20000' });

    it('quitar un ingrediente es solo una nota de cocina, sin precios ni políticas', () => {
      expect(prompt).toContain(
        '("sin cebolla", "sin tocineta", "salsas aparte", "bien asada", "sin hielo"): ponlas en notes de ESE producto y sigue con el pedido, sin mencionar precios, descuentos ni políticas.',
      );
    });

    it('las políticas de precio estandarizado e insumos externos son estrictamente reactivas', () => {
      expect(prompt).toContain('nunca las menciones por iniciativa propia, ni como advertencia, ni "por si acaso"');
      expect(prompt).toContain('ÚNICAMENTE si el cliente pide o exige que le bajen el precio por quitar algo');
      expect(prompt).toContain('precio estandarizado por receta y preparación');
      expect(prompt).toContain('ofrécele UNA opción más económica del INVENTARIO');
      expect(prompt).toContain('ÚNICAMENTE si el cliente propone enviar o traer sus propios ingredientes');
      expect(prompt).toContain('normas de salubridad y seguridad alimentaria');
    });

    it('el escalamiento usa el cierre institucional y el marcador, y solo en casos extremos', () => {
      expect(prompt).toContain(`responseToUser debe ser EXACTAMENTE: "${TOXIC_CLOSE_REPLY} ${PAUSE_AND_ALERT_TAG}"`);
      expect(prompt).toContain('insiste 3 o más veces');
      expect(prompt).toContain('Ante la duda, responde con normalidad.');
      expect(prompt).not.toMatch(/\{TOXIC_CLOSE\}|\{PAUSE_TAG\}/);
    });
  });

  describe('flujo del bot', () => {
    let service: MetaWhatsAppService;
    let prisma: any;
    let ai: { parseOrderIntent: jest.Mock };
    let emitted: Array<{ room: string; event: string; payload: any }>;
    let send: jest.SpyInstance;

    const payload = (body: string) => ({
      object: 'whatsapp_business_account',
      entry: [
        {
          id: '123456',
          changes: [
            {
              value: {
                messaging_product: 'whatsapp',
                metadata: { display_phone_number: '15550234567', phone_number_id: '9988776655' },
                messages: [{ from: '573009876543', id: `wamid.${Math.random()}`, timestamp: '1700000000', type: 'text', text: { body } }],
              },
              field: 'messages',
            },
          ],
        },
      ],
    });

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
        menuItem: { findMany: jest.fn().mockResolvedValue([{ id: 'item-1', name: 'Perro', price: 20000, isAvailable: true }]) },
        order: {
          create: jest.fn().mockImplementation(({ data }) => Promise.resolve({ id: 'o1', createdAt: new Date(), ...data })),
          count: jest.fn().mockResolvedValue(0),
          findFirst: jest.fn().mockResolvedValue(null),
        },
        autoReply: { findMany: jest.fn().mockResolvedValue([]) },
        chatHistory: {
          findMany: jest.fn().mockResolvedValue([]),
          findFirst: jest.fn().mockResolvedValue(null),
          create: jest.fn().mockResolvedValue({}),
        },
      };
      emitted = [];
      const gateway = new OrdersGateway({} as any, {} as any);
      gateway.server = {
        to: (room: string) => ({ emit: (event: string, data: any) => emitted.push({ room, event, payload: data }) }),
      } as any;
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

    const run = async (body: string, aiResult?: Record<string, unknown>) => {
      if (aiResult) ai.parseOrderIntent.mockResolvedValueOnce(aiResult);
      await service.processIncomingWebhook(payload(body), 'tok');
      return send.mock.calls.at(-1)?.[3] as string;
    };
    const saved = () => prisma.chatHistory.create.mock.calls.map(([arg]: any) => arg.data);

    it('[PAUSE_AND_ALERT]: el cliente recibe solo el cierre (sin el marcador), la IA se pausa y el Inbox recibe la alerta', async () => {
      const sent = await run('ya les dije que me lo dejen gratis, son unos ladrones', {
        intent: 'ORDER',
        orderType: 'DELIVERY',
        items: [{ productId: 'item-1', quantity: 1 }],
        deliveryAddress: 'Cra 52 # 76-10',
        paymentMethod: 'CASH',
        readyToConfirm: true,
        customerConfirmed: true,
        responseToUser: `${TOXIC_CLOSE_REPLY}\n${PAUSE_AND_ALERT_TAG}`,
      });

      expect(sent).toBe(TOXIC_CLOSE_REPLY);
      expect(send.mock.calls.every((call) => !String(call[3]).includes('PAUSE_AND_ALERT'))).toBe(true);
      // Ni un pedido de ese mensaje
      expect(prisma.order.create).not.toHaveBeenCalled();
      // Pausa de la IA + alerta con el motivo, en ese orden, y el historial sin el marcador
      expect(saved().slice(-3)).toEqual([
        expect.objectContaining({ role: 'model', message: TOXIC_CLOSE_REPLY }),
        expect.objectContaining({ role: 'system', message: BOT_PAUSED_MARKER }),
        expect.objectContaining({ role: 'system', message: attentionMarker(TOXIC_ESCALATION_REASON) }),
      ]);
      expect(saved().some((m: any) => m.message.includes('PAUSE_AND_ALERT'))).toBe(false);
      // WebSocket a la sala de chats (solo chats.view; no a la cocina)
      expect(emitted).toEqual([
        {
          room: 'restaurant_rest-1_chats',
          event: 'chat_attention_required',
          payload: expect.objectContaining({ restaurantId: 'rest-1', customerPhone: '573009876543', reason: TOXIC_ESCALATION_REASON }),
        },
      ]);
    });

    it('con la IA pausada, el siguiente mensaje del cliente no llama a la IA (no gasta tokens)', async () => {
      prisma.chatHistory.findFirst.mockImplementation(({ where }: any) =>
        Promise.resolve(where?.message?.in ? { message: BOT_PAUSED_MARKER, createdAt: new Date() } : null),
      );
      await run('¿me van a responder o qué?');
      expect(ai.parseOrderIntent).not.toHaveBeenCalled();
      expect(send).not.toHaveBeenCalled();
    });

    it('"sin cebolla" es una nota de cocina: sin mensajes de precios ni políticas, sin pausa ni alerta', async () => {
      const order = {
        intent: 'ORDER',
        orderType: 'TAKEAWAY',
        items: [{ productId: 'item-1', quantity: 1, notes: 'sin cebolla' }],
        customerName: 'Ana',
        paymentMethod: 'CASH',
        readyToConfirm: true,
        customerConfirmed: false,
        responseToUser: 'Perfecto, te dejo el resumen.',
      };
      const summary = await run('un perro sin cebolla para recoger, pago en efectivo', order);
      expect(summary).toContain('🛍️ *Para recoger*');
      expect(summary).not.toMatch(POLICY_TEXT);

      const registered = await run('sí', { ...order, customerConfirmed: true, responseToUser: 'Listo.' });
      expect(registered).toContain('✅ Pedido confirmado');
      expect(registered).not.toMatch(POLICY_TEXT);
      expect(prisma.order.create.mock.calls[0][0].data.notes).toBe('Perro: sin cebolla');

      expect(saved().some((m: any) => m.role === 'system')).toBe(false);
      expect(emitted.some((e) => e.event === 'chat_attention_required')).toBe(false);
    });

    it('un reclamo también deja la alerta de atención requerida en el Inbox', async () => {
      await run('el pedido llegó frío', { intent: 'COMPLAINT', items: [], responseToUser: 'Lo siento' });
      expect(saved().slice(-2)).toEqual([
        expect.objectContaining({ role: 'system', message: BOT_PAUSED_MARKER }),
        expect.objectContaining({ role: 'system', message: attentionMarker(COMPLAINT_ESCALATION_REASON) }),
      ]);
      expect(emitted[0]).toMatchObject({ event: 'chat_attention_required', payload: { reason: COMPLAINT_ESCALATION_REASON } });
    });
  });
});
