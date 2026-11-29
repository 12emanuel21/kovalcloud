import { AI_MODEL_PRICING, metaMarketingMessageUsd } from '../ai/ai-pricing';

/** Suma de AiUsageLog por restaurante (groupBy) */
export interface UsageGroup {
  restaurantId: string | null;
  _count: { _all: number };
  _sum: { promptTokens: number | null; completionTokens: number | null; totalTokens: number | null; estimatedCostUsd: number | null };
}

export interface UsageTotals {
  calls: number;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  costUsd: number;
  costCop: number;
}

export interface AiUsageRow {
  restaurantId: string;
  name: string;
  slug: string;
  estimatedDailyOrders: number | null;
  declaredTableCount: number | null;
  activeTables: number;
  month: UsageTotals;
  last30Days: UsageTotals;
  orders30Days: number;
  /** Costo de IA / pedidos de los últimos 30 días (null sin pedidos) */
  avgCostPerOrderUsd: number | null;
  avgCostPerOrderCop: number | null;
  /** Con pedidos diarios estimados: costo por pedido x pedidos x 30; si no, lo de los últimos 30 días */
  projectedMonthlyUsd: number;
  projectedMonthlyCop: number;
  projectionBasis: 'ESTIMATED_DAILY_ORDERS' | 'LAST_30_DAYS';
}

export interface AiUsageReport {
  generatedAt: string;
  usdCopRate: number;
  monthStart: string;
  rows: AiUsageRow[];
  totals: { month: UsageTotals; last30Days: UsageTotals; orders30Days: number };
  /** Costo promedio por pedido de toda la plataforma: base de la calculadora para cotizar */
  platformAvgCostPerOrderUsd: number | null;
  /** Consumo sin restaurante (p. ej. llamadas fuera de un chat) */
  unattributed: UsageTotals;
  pricing: typeof AI_MODEL_PRICING;
  /** USD por mensaje de marketing con la API oficial de Meta (calculadora; Baileys = $0) */
  metaMarketingMessageUsd: number;
}

const round = (value: number, decimals: number) => Math.round(value * 10 ** decimals) / 10 ** decimals;

export function toTotals(group: UsageGroup | undefined, rate: number): UsageTotals {
  const costUsd = group?._sum.estimatedCostUsd ?? 0;
  return {
    calls: group?._count._all ?? 0,
    promptTokens: group?._sum.promptTokens ?? 0,
    completionTokens: group?._sum.completionTokens ?? 0,
    totalTokens: group?._sum.totalTokens ?? 0,
    costUsd: round(costUsd, 4),
    costCop: Math.round(costUsd * rate),
  };
}

const addTotals = (a: UsageTotals, b: UsageTotals): UsageTotals => ({
  calls: a.calls + b.calls,
  promptTokens: a.promptTokens + b.promptTokens,
  completionTokens: a.completionTokens + b.completionTokens,
  totalTokens: a.totalTokens + b.totalTokens,
  costUsd: round(a.costUsd + b.costUsd, 4),
  costCop: a.costCop + b.costCop,
});

const EMPTY: UsageTotals = { calls: 0, promptTokens: 0, completionTokens: 0, totalTokens: 0, costUsd: 0, costCop: 0 };

/** Arma el reporte por restaurante con el mes actual, los últimos 30 días y la proyección mensual */
export function buildAiUsageReport(input: {
  now: Date;
  monthStart: Date;
  usdCopRate: number;
  /** Tarifa de Meta por mensaje de marketing; por defecto la de META_MARKETING_MESSAGE_USD */
  metaMarketingMessageUsd?: number;
  restaurants: Array<{ id: string; name: string; slug: string; estimatedDailyOrders: number | null; declaredTableCount: number | null }>;
  month: UsageGroup[];
  last30: UsageGroup[];
  orders30: Array<{ restaurantId: string; _count: { _all: number } }>;
  tables: Array<{ restaurantId: string; _count: { _all: number } }>;
}): AiUsageReport {
  const rate = input.usdCopRate;
  const byId = <T extends { restaurantId: string | null }>(groups: T[]) => new Map(groups.map((g) => [g.restaurantId, g]));
  const month = byId(input.month);
  const last30 = byId(input.last30);
  const orders = new Map(input.orders30.map((g) => [g.restaurantId, g._count._all]));
  const tables = new Map(input.tables.map((g) => [g.restaurantId, g._count._all]));

  const totalCost30 = input.restaurants.reduce((sum, r) => sum + (last30.get(r.id)?._sum.estimatedCostUsd ?? 0), 0);
  const totalOrders30 = input.restaurants.reduce((sum, r) => sum + (orders.get(r.id) ?? 0), 0);
  const platformAvg = totalOrders30 > 0 ? totalCost30 / totalOrders30 : null;

  const rows = input.restaurants.map((restaurant): AiUsageRow => {
    const m = toTotals(month.get(restaurant.id), rate);
    const l = toTotals(last30.get(restaurant.id), rate);
    const orders30 = orders.get(restaurant.id) ?? 0;
    const avg = orders30 > 0 ? (last30.get(restaurant.id)?._sum.estimatedCostUsd ?? 0) / orders30 : null;
    const perOrder = avg ?? platformAvg;
    const byEstimate = restaurant.estimatedDailyOrders !== null && restaurant.estimatedDailyOrders !== undefined && perOrder !== null;
    const projected = byEstimate ? perOrder! * restaurant.estimatedDailyOrders! * 30 : l.costUsd;
    return {
      restaurantId: restaurant.id,
      name: restaurant.name,
      slug: restaurant.slug,
      estimatedDailyOrders: restaurant.estimatedDailyOrders ?? null,
      declaredTableCount: restaurant.declaredTableCount ?? null,
      activeTables: tables.get(restaurant.id) ?? 0,
      month: m,
      last30Days: l,
      orders30Days: orders30,
      avgCostPerOrderUsd: avg === null ? null : round(avg, 6),
      avgCostPerOrderCop: avg === null ? null : round(avg * rate, 2),
      projectedMonthlyUsd: round(projected, 4),
      projectedMonthlyCop: Math.round(projected * rate),
      projectionBasis: byEstimate ? 'ESTIMATED_DAILY_ORDERS' : 'LAST_30_DAYS',
    };
  });

  return {
    generatedAt: input.now.toISOString(),
    usdCopRate: rate,
    monthStart: input.monthStart.toISOString(),
    rows: rows.sort((a, b) => b.last30Days.costUsd - a.last30Days.costUsd || a.name.localeCompare(b.name, 'es')),
    totals: {
      month: rows.reduce((acc, row) => addTotals(acc, row.month), EMPTY),
      last30Days: rows.reduce((acc, row) => addTotals(acc, row.last30Days), EMPTY),
      orders30Days: totalOrders30,
    },
    platformAvgCostPerOrderUsd: platformAvg === null ? null : round(platformAvg, 6),
    unattributed: toTotals(last30.get(null), rate),
    pricing: AI_MODEL_PRICING,
    metaMarketingMessageUsd: input.metaMarketingMessageUsd ?? metaMarketingMessageUsd(),
  };
}
