import { DEFAULT_META_MARKETING_MESSAGE_USD, metaMarketingMessageUsd } from '../ai/ai-pricing';
import { buildAiUsageReport } from './ai-usage-report';

describe('Calculadora del SuperAdmin · mensajes de marketing por la API oficial de Meta', () => {
  it('tarifa por mensaje configurable por env, con respaldo', () => {
    expect(metaMarketingMessageUsd({ META_MARKETING_MESSAGE_USD: '0.02' } as any)).toBe(0.02);
    expect(metaMarketingMessageUsd({ META_MARKETING_MESSAGE_USD: 'x' } as any)).toBe(DEFAULT_META_MARKETING_MESSAGE_USD);
    expect(metaMarketingMessageUsd({ META_MARKETING_MESSAGE_USD: '' } as any)).toBe(DEFAULT_META_MARKETING_MESSAGE_USD);
    expect(metaMarketingMessageUsd({} as any)).toBe(DEFAULT_META_MARKETING_MESSAGE_USD);
  });

  it('el reporte la incluye para la calculadora', () => {
    const base = { now: new Date('2026-11-29T15:00:00Z'), monthStart: new Date('2026-11-01T05:00:00Z'), usdCopRate: 4000, restaurants: [], month: [], last30: [], orders30: [], tables: [] };
    expect(buildAiUsageReport(base).metaMarketingMessageUsd).toBe(metaMarketingMessageUsd());
    expect(buildAiUsageReport({ ...base, metaMarketingMessageUsd: 0.03 }).metaMarketingMessageUsd).toBe(0.03);
  });
});
