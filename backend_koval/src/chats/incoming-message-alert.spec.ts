import { MetaWhatsAppService } from '../meta-whatsapp/meta-whatsapp.service';
import { OrdersGateway } from '../orders/orders.gateway';
import { BOT_PAUSED_MARKER } from './handover';
import { INCOMING_MESSAGE_EVENT, buildIncomingMessageAlert, messagePreview, messageTimestamp, resolveCustomerName } from './incoming-message-alert';

const CUSTOMER = '573002712039';
const NOW = new Date('2026-12-16T15:00:00Z');

describe('Aviso de mensaje entrante · datos', () => {
  it('vista previa de una línea, máximo 80 caracteres', () => {
    expect(messagePreview('  hola\n\nquiero   una pizza ')).toBe('hola quiero una pizza');
    const long = messagePreview('a'.repeat(200));
    expect(long).toHaveLength(80);
    expect(long.endsWith('…')).toBe(true);
  });

  it('nombre: el guardado del cliente; si no, el del perfil (salvo el genérico del canal)', () => {
    expect(resolveCustomerName('Ronaldo Jimenez', 'Ron')).toBe('Ronaldo Jimenez');
    expect(resolveCustomerName(null, 'Ron')).toBe('Ron');
    expect(resolveCustomerName(null, 'Cliente Baileys')).toBeNull();
    expect(resolveCustomerName('  ', 'Cliente WhatsApp')).toBeNull();
  });

  it('hora del mensaje de WhatsApp; sin dato válido o en el futuro, la de llegada', () => {
    expect(messageTimestamp('1765897200', NOW)).toBe(new Date(1765897200 * 1000).toISOString());
    expect(messageTimestamp(undefined, NOW)).toBe(NOW.toISOString());
    expect(messageTimestamp(String(NOW.getTime() / 1000 + 3600), NOW)).toBe(NOW.toISOString());
  });

  it('arma el evento con conversationId = teléfono', () => {
    expect(
      buildIncomingMessageAlert({ restaurantId: 'r1', phone: CUSTOMER, text: 'hola', profileName: 'Ron', requiresHumanAttention: true, now: NOW }),
    ).toEqual({
      restaurantId: 'r1',
      conversationId: CUSTOMER,
      phone: CUSTOMER,
      customerName: 'Ron',
      preview: 'hola',
      timestamp: NOW.toISOString(),
      requiresHumanAttention: true,
    });
  });
});

describe('OrdersGateway · whatsapp:incoming_message', () => {
  it('solo a la sala de chats del restaurante (chats.view): ni la cocina ni otros restaurantes', () => {
    const emit = jest.fn();
    const to = jest.fn().mockReturnValue({ emit });
    const gateway = new OrdersGateway({} as any, {} as any);
    gateway.server = { to } as any;
    const alert = buildIncomingMessageAlert({ restaurantId: 'r1', phone: CUSTOMER, text: 'hola', requiresHumanAttention: false });
    gateway.emitIncomingMessage(alert);
    expect(to).toHaveBeenCalledTimes(1);
    expect(to).toHaveBeenCalledWith('restaurant_r1_chats');
    expect(emit).toHaveBeenCalledWith(INCOMING_MESSAGE_EVENT, alert);
  });
});

describe('MetaWhatsAppService · avisa al panel cuando un cliente escribe', () => {
  const restaurant = {
    id: 'rest-1',
    name: 'TE AMO MIAMI',
    slug: 'te-amo-miami',
    isTemporarilyClosed: false,
    businessHours: null,
    extendedUntil: null,
    whatsappToken: 'TOKEN',
    whatsappPhoneId: 'PHONE',
    whatsappBotNumber: null,
    paymentDetails: null,
  };
  const webhook = (message: Record<string, unknown>, value: Record<string, unknown> = {}) => ({
    entry: [{ changes: [{ value: { metadata: { phone_number_id: 'PHONE' }, messages: [{ from: CUSTOMER, ...message }], ...value } }] }],
  });

  let prisma: any;
  let gateway: any;
  let service: MetaWhatsAppService;

  beforeEach(() => {
    prisma = {
      restaurant: { findFirst: jest.fn().mockResolvedValue(restaurant) },
      chatHistory: { findFirst: jest.fn().mockResolvedValue(null), findMany: jest.fn().mockResolvedValue([]), create: jest.fn().mockResolvedValue({}) },
      customer: { findUnique: jest.fn().mockResolvedValue({ name: 'Ronaldo Jimenez' }) },
      order: { findFirst: jest.fn().mockResolvedValue(null) },
      menuItem: { findMany: jest.fn().mockResolvedValue([]) },
      autoReply: { findMany: jest.fn().mockResolvedValue([]) },
    };
    gateway = { emitIncomingMessage: jest.fn(), emitNewOrder: jest.fn(), emitOrderUpdated: jest.fn() };
    const ai = { parseOrderIntent: jest.fn().mockResolvedValue({ intent: 'QUESTION', responseToUser: '¡Claro!', items: [] }) };
    service = new MetaWhatsAppService(prisma, ai as any, gateway, {
      findByPhone: jest.fn().mockResolvedValue({ termsAcceptedAt: new Date() }),
      safeTouch: jest.fn(),
    } as any);
    jest.spyOn(service, 'sendTextMessage').mockResolvedValue({});
  });

  afterEach(() => jest.restoreAllMocks());

  it('chat atendido por una persona (bot pausado): aviso con requiere atención y el nombre guardado', async () => {
    prisma.chatHistory.findFirst.mockImplementation(({ where }: any) =>
      Promise.resolve(where.role === 'system' ? { message: BOT_PAUSED_MARKER, createdAt: new Date() } : null),
    );
    await service.processIncomingWebhook(
      webhook({ type: 'text', text: { body: '¿ya salió mi pedido?' }, timestamp: '1765897200' }, { contacts: [{ profile: { name: 'Ron' } }] }),
      '',
      false,
      ['rest-1'],
    );
    expect(prisma.customer.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { restaurantId_phone: { restaurantId: 'rest-1', phone: CUSTOMER } } }),
    );
    expect(gateway.emitIncomingMessage).toHaveBeenCalledTimes(1);
    expect(gateway.emitIncomingMessage).toHaveBeenCalledWith({
      restaurantId: 'rest-1',
      conversationId: CUSTOMER,
      phone: CUSTOMER,
      customerName: 'Ronaldo Jimenez',
      preview: '¿ya salió mi pedido?',
      timestamp: new Date(1765897200 * 1000).toISOString(),
      requiresHumanAttention: true,
    });
  });

  it('una notificación de estado (entregado / leído) no es un mensaje del cliente: sin aviso', async () => {
    await service.processIncomingWebhook(
      { entry: [{ changes: [{ value: { metadata: { phone_number_id: 'PHONE' }, statuses: [{ status: 'read' }] } }] }] },
      '',
      false,
      ['rest-1'],
    );
    expect(gateway.emitIncomingMessage).not.toHaveBeenCalled();
  });

  it('si el aviso falla, el mensaje del cliente se procesa igual', async () => {
    prisma.chatHistory.findFirst.mockImplementation(({ where }: any) =>
      Promise.resolve(where.role === 'system' ? { message: BOT_PAUSED_MARKER, createdAt: new Date() } : null),
    );
    gateway.emitIncomingMessage.mockImplementation(() => {
      throw new Error('socket caído');
    });
    await service.processIncomingWebhook(webhook({ type: 'text', text: { body: 'hola' } }), '', false, ['rest-1']);
    expect(prisma.chatHistory.create).toHaveBeenCalledWith({ data: expect.objectContaining({ role: 'user', message: 'hola' }) });
  });
});
