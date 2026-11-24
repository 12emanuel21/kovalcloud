import { ChatsService } from './chats.service';
import { BOT_PAUSED_MARKER, BOT_RESUMED_MARKER, attentionMarker, resolveAttention } from './handover';
import { OrdersGateway } from '../orders/orders.gateway';

const REASON = 'Cliente insistente o conflicto en chat';
const at = (minutesAgo: number) => new Date(Date.now() - minutesAgo * 60_000);

describe('Inbox · atención requerida (IA pausada por escalamiento)', () => {
  describe('resolveAttention', () => {
    const paused = { botPaused: true, resumesAt: at(-600) };
    const pause = { message: BOT_PAUSED_MARKER, createdAt: at(10) };
    const alert = { message: attentionMarker(REASON), createdAt: at(10) };

    it('pausa + alerta posterior, sin respuesta del equipo: requiere atención, con el motivo', () => {
      expect(resolveAttention(paused, pause, alert, null)).toEqual({ needsHumanAttention: true, escalationReason: REASON });
      // Una respuesta del equipo anterior a la alerta no la limpia
      expect(resolveAttention(paused, pause, alert, at(30)).needsHumanAttention).toBe(true);
    });

    it('se limpia al responder el equipo, al reactivar la IA o si la pausa es posterior (otra pausa manual)', () => {
      expect(resolveAttention(paused, pause, alert, at(1))).toEqual({ needsHumanAttention: false, escalationReason: null });
      expect(resolveAttention({ botPaused: false, resumesAt: null }, { message: BOT_RESUMED_MARKER, createdAt: at(1) }, alert, null)
        .needsHumanAttention).toBe(false);
      expect(resolveAttention(paused, { message: BOT_PAUSED_MARKER, createdAt: at(1) }, alert, null).needsHumanAttention).toBe(false);
      expect(resolveAttention(paused, pause, null, null).needsHumanAttention).toBe(false);
    });
  });

  describe('ChatsService', () => {
    let prisma: any;
    let service: ChatsService;

    beforeEach(() => {
      prisma = {
        $queryRaw: jest.fn(),
        restaurant: { findUnique: jest.fn().mockResolvedValue({ id: 'rest-1', whatsappPhoneId: null, whatsappToken: null }) },
        chatHistory: { groupBy: jest.fn().mockResolvedValue([]), findFirst: jest.fn().mockResolvedValue(null), create: jest.fn() },
      };
      service = new ChatsService(prisma, {} as any);
    });

    it('la bandeja marca y pone primero los chats que requieren atención', async () => {
      prisma.$queryRaw
        .mockResolvedValueOnce([
          { customerPhone: '573001', message: 'son unos ladrones', role: 'user', createdAt: at(10) },
          { customerPhone: '573002', message: 'hola', role: 'user', createdAt: at(1) },
        ])
        .mockResolvedValueOnce([{ customerPhone: '573001', message: BOT_PAUSED_MARKER, createdAt: at(10) }])
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([{ customerPhone: '573001', message: attentionMarker(REASON), createdAt: at(10) }]);

      const result = await service.listConversations('rest-1');

      expect(result.map((c) => c.customerPhone)).toEqual(['573001', '573002']);
      expect(result[0]).toMatchObject({ botPaused: true, needsHumanAttention: true, escalationReason: REASON });
      expect(result[1]).toMatchObject({ needsHumanAttention: false, escalationReason: null });
      // El filtro de la alerta viaja como parámetro
      expect(prisma.$queryRaw.mock.calls[3]).toContain('[SYSTEM_ATTENTION_REQUIRED]%');
    });

    it('el estado del chat trae la alerta; al responder el equipo (o reactivar) desaparece', async () => {
      let agentAt: Date | null = null;
      prisma.chatHistory.findFirst.mockImplementation(({ where }: any) => {
        if (where.role === 'agent') return Promise.resolve(agentAt ? { createdAt: agentAt } : null);
        if (where.message?.in) return Promise.resolve({ message: BOT_PAUSED_MARKER, createdAt: at(10) });
        if (where.message?.startsWith) return Promise.resolve({ message: attentionMarker(REASON), createdAt: at(10) });
        return Promise.resolve(null);
      });

      await expect(service.getStatus('rest-1', '573001')).resolves.toMatchObject({
        botPaused: true,
        needsHumanAttention: true,
        escalationReason: REASON,
      });

      agentAt = at(0);
      await expect(service.getStatus('rest-1', '573001')).resolves.toMatchObject({
        botPaused: true,
        needsHumanAttention: false,
        escalationReason: null,
      });
    });
  });

  it('el gateway envía la alerta solo a la sala del restaurante (no a la cocina)', () => {
    const emitted: Array<{ room: string; event: string }> = [];
    const gateway = new OrdersGateway({} as any, {} as any);
    gateway.server = { to: (room: string) => ({ emit: (event: string) => emitted.push({ room, event }) }) } as any;
    gateway.emitChatAttention('rest-1', { customerPhone: '573001', reason: REASON });
    expect(emitted).toEqual([{ room: 'restaurant_rest-1', event: 'chat_attention_required' }]);
  });
});
