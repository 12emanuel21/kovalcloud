import { NotFoundException, UnauthorizedException } from '@nestjs/common';
import { generateText } from 'ai';
import { AiService } from '../ai/ai.service';
import { withAiUsageContext } from '../ai/ai-usage-context';
import { SystemHealthService } from './system-health.service';
import { baileysIssue, classifyGeminiError, classifyMetaError } from './system-health';
import { WhatsappSessionSyncController } from '../whatsapp-gateway/whatsapp-session-sync.controller';
import { MetaWhatsAppService } from '../meta-whatsapp/meta-whatsapp.service';

jest.mock('ai', () => ({ ...jest.requireActual('ai'), generateObject: jest.fn(), generateText: jest.fn() }));
jest.mock('@ai-sdk/google', () => ({ google: (modelId: string) => ({ modelId }) }));

const generateTextMock = generateText as jest.Mock;
const flush = async () => {
  for (let i = 0; i < 5; i++) await new Promise((resolve) => setImmediate(resolve));
};
/** Error como los del AI SDK (APICallError) */
const apiError = (statusCode: number, responseBody: string) => Object.assign(new Error(`HTTP ${statusCode}`), { statusCode, responseBody });

const healthDb = () => ({
  systemHealthEvent: {
    findFirst: jest.fn().mockResolvedValue(null),
    create: jest.fn().mockResolvedValue({}),
    update: jest.fn().mockResolvedValue({}),
    updateMany: jest.fn().mockResolvedValue({ count: 1 }),
  },
  restaurant: { findFirst: jest.fn().mockResolvedValue({ id: 'rest-1' }), findUnique: jest.fn().mockResolvedValue({ id: 'rest-1' }) },
});

describe('Radar de Catástrofes · SystemHealthEvent', () => {
  const env = { ...process.env };
  beforeEach(() => {
    jest.clearAllMocks();
    // Solo un modelo: el error llega tal cual (sin respaldo)
    process.env.GEMINI_MODEL = 'gemini-2.5-flash';
    process.env.GEMINI_FALLBACK_MODEL = 'gemini-2.5-flash';
  });
  afterAll(() => {
    process.env = env;
  });

  describe('clasificación', () => {
    it('Gemini: cuota (429 / RESOURCE_EXHAUSTED), saldo (402) y clave (403 / API_KEY_INVALID); lo demás no alerta', () => {
      expect(classifyGeminiError(apiError(429, '{"error":{"status":"RESOURCE_EXHAUSTED"}}'), 'gemini-2.5-flash')).toMatchObject({
        service: 'GEMINI',
        severity: 'CRITICAL',
        code: '429_QUOTA',
      });
      // RetryError del AI SDK con el error real en lastError
      expect(classifyGeminiError({ name: 'AI_RetryError', message: 'Failed after 1 attempts', lastError: apiError(429, 'quota exceeded') }, 'm')?.code).toBe('429_QUOTA');
      expect(classifyGeminiError(apiError(402, 'Payment required'), 'm')?.code).toBe('402_BILLING');
      expect(classifyGeminiError(apiError(403, 'PERMISSION_DENIED'), 'm')?.code).toBe('403_INVALID_KEY');
      // Gemini responde 400 con API_KEY_INVALID cuando la clave no sirve
      expect(classifyGeminiError(apiError(400, '{"reason":"API_KEY_INVALID"}'), 'm')?.code).toBe('403_INVALID_KEY');
      expect(classifyGeminiError(apiError(429, 'x'), 'gemini-2.5-flash')?.message.startsWith('[gemini-2.5-flash]')).toBe(true);
      expect(classifyGeminiError(new Error('Tiempo agotado tras 10000 ms'), 'm')).toBeNull();
      expect(classifyGeminiError(apiError(500, 'internal'), 'm')).toBeNull();
    });

    it('Meta: token (190), saldo (131042), cuenta restringida, límites; errores de un solo destinatario no alertan', () => {
      expect(classifyMetaError({ code: 190, message: 'Error validating access token' })).toMatchObject({ severity: 'CRITICAL', code: 'TOKEN_EXPIRED' });
      expect(classifyMetaError({ code: 131042 })?.code).toBe('402_BILLING');
      expect(classifyMetaError({ code: 368 })?.code).toBe('ACCOUNT_RESTRICTED');
      expect(classifyMetaError({ code: 130429 })).toMatchObject({ severity: 'WARNING', code: 'RATE_LIMIT' });
      expect(classifyMetaError({ code: 131047, message: 'Re-engagement message' })).toBeNull();
      expect(classifyMetaError(undefined)).toBeNull();
    });

    it('Baileys: desconectada = CRITICAL, QR pendiente / reintentando = WARNING, conectada = nada que registrar', () => {
      expect(baileysIssue({ state: 'DISCONNECTED', code: 'SESSION_DISCONNECTED', statusCode: 401 })).toMatchObject({ severity: 'CRITICAL', code: 'SESSION_DISCONNECTED' });
      expect(baileysIssue({ state: 'QR_REQUIRED' })).toMatchObject({ severity: 'WARNING', code: 'QR_REQUIRED' });
      expect(baileysIssue({ state: 'RECONNECTING' })).toMatchObject({ severity: 'WARNING', code: 'CONNECTION_UNSTABLE' });
      expect(baileysIssue({ state: 'CONNECTED' })).toBeNull();
    });
  });

  describe('Gemini', () => {
    it('429 registra la alerta (sin bloquear: el error sigue su curso) y la primera respuesta sana la resuelve una sola vez', async () => {
      const db = healthDb();
      const health = new SystemHealthService(db as any);
      const ai = new AiService(undefined, health);
      generateTextMock.mockRejectedValueOnce(apiError(429, 'RESOURCE_EXHAUSTED'));
      await expect(withAiUsageContext({ restaurantId: 'rest-1' }, () => ai.transcribeAudio(Buffer.from('a'), 'audio/ogg'))).rejects.toThrow();
      await flush();
      expect(db.systemHealthEvent.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ restaurantId: null, service: 'GEMINI', severity: 'CRITICAL', code: '429_QUOTA' }),
      });

      generateTextMock.mockResolvedValue({ text: 'ok' });
      await ai.transcribeAudio(Buffer.from('a'), 'audio/ogg');
      await ai.transcribeAudio(Buffer.from('a'), 'audio/ogg');
      await flush();
      expect(db.systemHealthEvent.updateMany).toHaveBeenCalledTimes(1);
      expect(db.systemHealthEvent.updateMany.mock.calls[0][0]).toEqual({
        where: { service: 'GEMINI', resolvedAt: null, message: { startsWith: '[gemini-2.5-flash]' } },
        data: { resolvedAt: expect.any(Date) },
      });
    });

    it('403 de clave inválida; la misma falla abierta se actualiza (no se duplica)', async () => {
      const db = healthDb();
      db.systemHealthEvent.findFirst.mockResolvedValue({ id: 'evt-1' });
      const ai = new AiService(undefined, new SystemHealthService(db as any));
      generateTextMock.mockRejectedValueOnce(apiError(403, 'API key not valid'));
      await expect(ai.transcribeAudio(Buffer.from('a'), 'audio/ogg')).rejects.toThrow();
      await flush();
      expect(db.systemHealthEvent.findFirst.mock.calls[0][0].where).toEqual({ service: 'GEMINI', code: '403_INVALID_KEY', restaurantId: null, resolvedAt: null });
      expect(db.systemHealthEvent.create).not.toHaveBeenCalled();
      expect(db.systemHealthEvent.update.mock.calls[0][0]).toMatchObject({ where: { id: 'evt-1' }, data: { occurrences: { increment: 1 } } });
    });

    it('si el registro falla (BD caída), la llamada a Gemini responde igual', async () => {
      const db = healthDb();
      db.systemHealthEvent.updateMany.mockRejectedValue(new Error('db caída'));
      const ai = new AiService(undefined, new SystemHealthService(db as any));
      generateTextMock.mockResolvedValueOnce({ text: 'hola' });
      await expect(ai.transcribeAudio(Buffer.from('a'), 'audio/ogg')).resolves.toBe('hola');
      await flush();
    });
  });

  describe('WhatsApp', () => {
    it('Baileys: la caída queda abierta en el restaurante y al reconectar se resuelve', async () => {
      const db = healthDb();
      const health = new SystemHealthService(db as any);
      const controller = new WhatsappSessionSyncController(db as any, health);
      const key = process.env.INTERNAL_API_KEY;
      process.env.INTERNAL_API_KEY = 'clave-interna-de-pruebas-123456';
      try {
        await expect(controller.sessionStatus('mala', { restaurantId: 'rest-1', state: 'DISCONNECTED' })).rejects.toBeInstanceOf(UnauthorizedException);
        await controller.sessionStatus('clave-interna-de-pruebas-123456', {
          restaurantId: 'rest-1',
          state: 'DISCONNECTED',
          code: 'SESSION_DISCONNECTED',
          statusCode: 401,
          reason: 'logged out',
        });
        expect(db.systemHealthEvent.create).toHaveBeenCalledWith({
          data: expect.objectContaining({ restaurantId: 'rest-1', service: 'BAILEYS', severity: 'CRITICAL', code: 'SESSION_DISCONNECTED' }),
        });
        // El problema anterior distinto (ej. QR) queda resuelto: uno abierto a la vez
        expect(db.systemHealthEvent.updateMany.mock.calls[0][0].where).toEqual({
          service: 'BAILEYS',
          restaurantId: 'rest-1',
          resolvedAt: null,
          code: { not: 'SESSION_DISCONNECTED' },
        });

        db.systemHealthEvent.updateMany.mockClear();
        await expect(controller.sessionStatus('clave-interna-de-pruebas-123456', { restaurantId: 'rest-1', state: 'CONNECTED' })).resolves.toEqual({
          success: true,
          resolved: 1,
        });
        expect(db.systemHealthEvent.updateMany).toHaveBeenCalledWith({
          where: { service: 'BAILEYS', resolvedAt: null, restaurantId: 'rest-1' },
          data: { resolvedAt: expect.any(Date) },
        });

        db.restaurant.findUnique.mockResolvedValueOnce(null);
        await expect(controller.sessionStatus('clave-interna-de-pruebas-123456', { restaurantId: 'otro', state: 'CONNECTED' })).rejects.toBeInstanceOf(NotFoundException);
      } finally {
        process.env.INTERNAL_API_KEY = key;
      }
    });

    it('Meta: token vencido (190) se registra en el restaurante de esa línea; un envío sano lo resuelve', async () => {
      const db = healthDb();
      const health = new SystemHealthService(db as any);
      const meta = new MetaWhatsAppService(db as any, {} as any, {} as any, {} as any, health);
      const fetchMock = jest.spyOn(global, 'fetch' as any);
      fetchMock.mockResolvedValueOnce({ ok: false, status: 401, json: async () => ({ error: { code: 190, message: 'Session has expired' } }) } as any);
      await meta.sendTextMessage('pid-1', 'tok', '573001234567', 'hola');
      await flush();
      expect(db.restaurant.findFirst).toHaveBeenCalledWith({ where: { whatsappPhoneId: 'pid-1' }, select: { id: true } });
      expect(db.systemHealthEvent.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ restaurantId: 'rest-1', service: 'META_WHATSAPP', code: 'TOKEN_EXPIRED', severity: 'CRITICAL' }),
      });

      fetchMock.mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ messages: [{ id: 'wamid' }] }) } as any);
      await meta.sendTextMessage('pid-1', 'tok', '573001234567', 'hola');
      await flush();
      expect(db.systemHealthEvent.updateMany).toHaveBeenCalledWith({
        where: { service: 'META_WHATSAPP', resolvedAt: null, restaurant: { whatsappPhoneId: 'pid-1' } },
        data: { resolvedAt: expect.any(Date) },
      });
      fetchMock.mockRestore();
    });
  });
});
