import { generateText } from 'ai';
import { AiService } from './ai.service';
import { AiUsageService, extractUsage } from './ai-usage.service';
import { withAiUsageContext } from './ai-usage-context';
import { DEFAULT_USD_COP_RATE, estimateCostUsd, pricingFor, usdCopRate } from './ai-pricing';
import { AdminService } from '../admin/admin.service';
import { buildAiUsageReport } from '../admin/ai-usage-report';

jest.mock('ai', () => ({ ...jest.requireActual('ai'), generateObject: jest.fn(), generateText: jest.fn() }));
jest.mock('@ai-sdk/google', () => ({ google: (modelId: string) => ({ modelId }) }));

const generateTextMock = generateText as jest.Mock;
const flush = () => new Promise((resolve) => setImmediate(resolve));

describe('Consumo de IA (AiUsageLog) y costos', () => {
  afterEach(() => jest.clearAllMocks());

  describe('tarifas', () => {
    it('costo por modelo (USD por millón de tokens de entrada y salida)', () => {
      expect(estimateCostUsd('gemini-2.5-flash', 1_000_000, 0)).toBeCloseTo(0.3);
      expect(estimateCostUsd('gemini-2.5-flash', 0, 1_000_000)).toBeCloseTo(2.5);
      expect(estimateCostUsd('gemini-2.0-flash', 2000, 500)).toBeCloseTo((2000 * 0.1 + 500 * 0.4) / 1e6);
      // Versión con sufijo, prefijo "models/" y modelo desconocido (se cobra como el principal)
      expect(pricingFor('models/gemini-2.5-flash-lite-001')).toEqual({ inputPerMillion: 0.1, outputPerMillion: 0.4 });
      expect(pricingFor('gemini-9-ultra')).toEqual({ inputPerMillion: 0.3, outputPerMillion: 2.5 });
    });

    it('TRM configurable por env con respaldo', () => {
      expect(usdCopRate({ AI_USD_COP_RATE: '4150' } as any)).toBe(4150);
      expect(usdCopRate({ AI_USD_COP_RATE: 'x' } as any)).toBe(DEFAULT_USD_COP_RATE);
      expect(usdCopRate({} as any)).toBe(DEFAULT_USD_COP_RATE);
    });

    it('lee el uso del AI SDK o, si falta, el usageMetadata de Gemini', () => {
      expect(extractUsage({ usage: { inputTokens: 1200, outputTokens: 80, totalTokens: 1280 } })).toEqual({
        promptTokens: 1200,
        completionTokens: 80,
        totalTokens: 1280,
      });
      expect(
        extractUsage({ providerMetadata: { google: { usageMetadata: { promptTokenCount: 50, candidatesTokenCount: 10, totalTokenCount: 60 } } } }),
      ).toEqual({ promptTokens: 50, completionTokens: 10, totalTokens: 60 });
      expect(extractUsage({ text: 'sin uso' })).toBeNull();
    });
  });

  describe('registro no bloqueante', () => {
    it('cada respuesta exitosa guarda modelo que respondió, operación, tokens, costo y restaurante', async () => {
      const create = jest.fn().mockResolvedValue({});
      const service = new AiService(new AiUsageService({ aiUsageLog: { create } } as any));
      generateTextMock.mockResolvedValueOnce({ text: 'dos perros', usage: { inputTokens: 1000, outputTokens: 100, totalTokens: 1100 } });
      await expect(
        withAiUsageContext({ restaurantId: 'rest-1' }, () => service.transcribeAudio(Buffer.from('a'), 'audio/ogg')),
      ).resolves.toBe('dos perros');
      await flush();
      expect(create).toHaveBeenCalledWith({
        data: {
          restaurantId: 'rest-1',
          model: 'gemini-2.5-flash',
          operation: 'Transcripción',
          promptTokens: 1000,
          completionTokens: 100,
          totalTokens: 1100,
          estimatedCostUsd: estimateCostUsd('gemini-2.5-flash', 1000, 100),
        },
      });
    });

    it('si la BD falla al registrar, la respuesta del chat sigue igual', async () => {
      const create = jest.fn().mockRejectedValue(new Error('db caída'));
      const service = new AiService(new AiUsageService({ aiUsageLog: { create } } as any));
      generateTextMock.mockResolvedValueOnce({ text: 'hola', usage: { inputTokens: 10, outputTokens: 2, totalTokens: 12 } });
      await expect(service.transcribeAudio(Buffer.from('a'), 'audio/ogg')).resolves.toBe('hola');
      await flush();
      expect(create).toHaveBeenCalled();
    });

    it('si el registro lanza de inmediato, tampoco afecta; sin servicio de consumo funciona igual', async () => {
      const broken = { record: jest.fn(() => { throw new Error('boom'); }) };
      generateTextMock.mockResolvedValueOnce({ text: 'ok', usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 } });
      await expect(new AiService(broken as any).transcribeAudio(Buffer.from('a'), 'audio/ogg')).resolves.toBe('ok');
      generateTextMock.mockResolvedValueOnce({ text: 'ok2' });
      await expect(new AiService().transcribeAudio(Buffer.from('a'), 'audio/ogg')).resolves.toBe('ok2');
    });
  });

  describe('reporte del SuperAdmin', () => {
    const usage = (restaurantId: string | null, calls: number, prompt: number, completion: number, cost: number) => ({
      restaurantId,
      _count: { _all: calls },
      _sum: { promptTokens: prompt, completionTokens: completion, totalTokens: prompt + completion, estimatedCostUsd: cost },
    });
    const restaurants = [
      { id: 'r1', name: 'Betania', slug: 'betania', estimatedDailyOrders: 40, declaredTableCount: 12 },
      { id: 'r2', name: 'Arepas', slug: 'arepas', estimatedDailyOrders: null, declaredTableCount: null },
      { id: 'r3', name: 'Nuevo', slug: 'nuevo', estimatedDailyOrders: 10, declaredTableCount: 5 },
    ];
    const input = {
      now: new Date('2026-11-28T15:00:00Z'),
      monthStart: new Date('2026-11-01T05:00:00Z'),
      usdCopRate: 4000,
      restaurants,
      month: [usage('r1', 300, 900_000, 60_000, 0.42), usage('r2', 50, 100_000, 10_000, 0.055)],
      last30: [usage('r1', 400, 1_200_000, 80_000, 0.56), usage('r2', 60, 120_000, 12_000, 0.066), usage(null, 3, 9000, 1000, 0.01)],
      orders30: [{ restaurantId: 'r1', _count: { _all: 800 } }, { restaurantId: 'r2', _count: { _all: 100 } }],
      tables: [{ restaurantId: 'r1', _count: { _all: 10 } }],
    };

    it('por restaurante: llamadas, tokens, costo USD/COP, costo por pedido y proyección mensual', () => {
      const report = buildAiUsageReport(input);
      const betania = report.rows.find((r) => r.restaurantId === 'r1')!;
      expect(betania).toMatchObject({
        estimatedDailyOrders: 40,
        declaredTableCount: 12,
        activeTables: 10,
        month: { calls: 300, promptTokens: 900_000, completionTokens: 60_000, totalTokens: 960_000, costUsd: 0.42, costCop: 1680 },
        last30Days: { calls: 400, costUsd: 0.56, costCop: 2240 },
        orders30Days: 800,
        avgCostPerOrderUsd: 0.0007,
        avgCostPerOrderCop: 2.8,
        projectionBasis: 'ESTIMATED_DAILY_ORDERS',
      });
      // 0,0007 USD por pedido x 40 pedidos x 30 días
      expect(betania.projectedMonthlyUsd).toBeCloseTo(0.84);
      expect(betania.projectedMonthlyCop).toBe(3360);
    });

    it('sin pedidos diarios estimados: proyección = últimos 30 días; sin pedidos propios: promedio de la plataforma', () => {
      const report = buildAiUsageReport(input);
      expect(report.rows.find((r) => r.restaurantId === 'r2')).toMatchObject({ projectionBasis: 'LAST_30_DAYS', projectedMonthlyUsd: 0.066 });
      const nuevo = report.rows.find((r) => r.restaurantId === 'r3')!;
      // Plataforma: (0,56 + 0,066) / 900 pedidos
      expect(report.platformAvgCostPerOrderUsd).toBeCloseTo(0.626 / 900, 6);
      expect(nuevo.avgCostPerOrderUsd).toBeNull();
      expect(nuevo.projectedMonthlyUsd).toBeCloseTo((0.626 / 900) * 10 * 30, 4);
      expect(nuevo.month.calls).toBe(0);
    });

    it('totales, consumo sin restaurante y orden por costo', () => {
      const report = buildAiUsageReport(input);
      expect(report.rows.map((r) => r.restaurantId)).toEqual(['r1', 'r2', 'r3']);
      expect(report.totals.last30Days).toMatchObject({ calls: 460, costUsd: 0.626 });
      expect(report.totals.orders30Days).toBe(900);
      expect(report.unattributed).toMatchObject({ calls: 3, costUsd: 0.01 });
      expect(report.usdCopRate).toBe(4000);
      expect(report.pricing['gemini-2.5-flash']).toBeDefined();
    });

    it('el servicio agrupa por restaurante desde el inicio del mes y los últimos 30 días', async () => {
      const prisma: any = {
        restaurant: { findMany: jest.fn().mockResolvedValue(restaurants), findUnique: jest.fn().mockResolvedValue({ id: 'r1' }), update: jest.fn() },
        aiUsageLog: { groupBy: jest.fn().mockResolvedValue([]) },
        order: { groupBy: jest.fn().mockResolvedValue([]) },
        restaurantTable: { groupBy: jest.fn().mockResolvedValue([]) },
      };
      const admin = new AdminService(prisma, {} as any, {} as any);
      const report = await admin.aiUsageReport(new Date('2026-11-28T15:00:00Z'));
      const [monthCall, last30Call] = prisma.aiUsageLog.groupBy.mock.calls.map(([args]: any) => args);
      // 1 de noviembre a las 00:00 en Colombia
      expect(monthCall.where.createdAt.gte.toISOString()).toBe('2026-11-01T05:00:00.000Z');
      expect(last30Call.where.createdAt.gte.toISOString()).toBe('2026-10-29T15:00:00.000Z');
      expect(prisma.order.groupBy.mock.calls[0][0].where.status).toEqual({ not: 'CANCELLED' });
      expect(report.rows).toHaveLength(3);

      await admin.updateRestaurantProfile('r1', { estimatedDailyOrders: 60, declaredTableCount: null });
      expect(prisma.restaurant.update.mock.calls[0][0].data).toEqual({ estimatedDailyOrders: 60, declaredTableCount: null });
    });
  });
});
