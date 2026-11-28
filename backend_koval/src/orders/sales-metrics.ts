import { businessDayStart } from './daily-number';

/** Rangos del dashboard (días de jornada, incluida la de hoy) */
export const METRICS_RANGE_DAYS = [7, 30, 90] as const;
export const DEFAULT_METRICS_DAYS = 7;
const TOP_LIMIT = 5;
const DAY_MS = 24 * 60 * 60 * 1000;

export interface MetricsOrder {
  total: number;
  status: string;
  items: Array<{ menuItemId: string; quantity: number; subtotal: number; menuItem?: { name: string } | null }>;
}

export interface MetricsProduct {
  id: string;
  name: string;
}

export interface ProductSales {
  menuItemId: string;
  name: string;
  unitsSold: number;
  revenue: number;
}

export interface SalesMetrics {
  range: { days: number; from: string; to: string };
  totalOrders: number;
  totalSales: number;
  /** Ventas / pedidos (pesos enteros); 0 sin pedidos */
  averageTicket: number;
  /** Pedidos por día de jornada en el rango (un decimal) */
  averageDailyOrders: number;
  /** Ventas por día de jornada en el rango (pesos enteros) */
  averageDailySales: number;
  /** Top 5 por unidades (desempate: ingresos) */
  topSellingProducts: ProductSales[];
  /** Top 5 productos activos con menos unidades, incluidos los que no vendieron nada */
  leastSellingProducts: ProductSales[];
}

/** ?days= del dashboard -> 7, 30 o 90 (cualquier otro valor: 7) */
export function resolveMetricsDays(value: string | number | null | undefined): number {
  const days = Number(value);
  return (METRICS_RANGE_DAYS as readonly number[]).includes(days) ? days : DEFAULT_METRICS_DAYS;
}

/** Desde el inicio de la jornada de hace (days - 1) días hasta ahora (hora del local) */
export function metricsRange(days: number, now: Date = new Date()): { from: Date; to: Date } {
  return { from: new Date(businessDayStart(now).getTime() - (days - 1) * DAY_MS), to: now };
}

const byUnitsDesc = (a: ProductSales, b: ProductSales) =>
  b.unitsSold - a.unitsSold || b.revenue - a.revenue || a.name.localeCompare(b.name, 'es');
const byUnitsAsc = (a: ProductSales, b: ProductSales) =>
  a.unitsSold - b.unitsSold || a.revenue - b.revenue || a.name.localeCompare(b.name, 'es');

/**
 * Métricas de ventas de los pedidos del rango. Los cancelados no cuentan. Ventas = total del pedido
 * (productos + domicilio); ingresos por producto = subtotal de sus líneas.
 */
export function computeSalesMetrics(
  orders: MetricsOrder[],
  activeProducts: MetricsProduct[],
  days: number,
  range: { from: Date; to: Date },
): SalesMetrics {
  const valid = orders.filter((order) => order.status !== 'CANCELLED');
  const totalSales = valid.reduce((sum, order) => sum + (Number(order.total) || 0), 0);
  const totalOrders = valid.length;

  const sales = new Map<string, ProductSales>();
  for (const order of valid) {
    for (const item of order.items ?? []) {
      const current = sales.get(item.menuItemId) ?? {
        menuItemId: item.menuItemId,
        name: item.menuItem?.name ?? 'Producto eliminado',
        unitsSold: 0,
        revenue: 0,
      };
      current.unitsSold += Number(item.quantity) || 0;
      current.revenue += Number(item.subtotal) || 0;
      sales.set(item.menuItemId, current);
    }
  }

  const topSellingProducts = [...sales.values()].filter((p) => p.unitsSold > 0).sort(byUnitsDesc).slice(0, TOP_LIMIT);
  const leastSellingProducts = activeProducts
    .map((product) => ({
      menuItemId: product.id,
      name: product.name,
      unitsSold: sales.get(product.id)?.unitsSold ?? 0,
      revenue: sales.get(product.id)?.revenue ?? 0,
    }))
    .sort(byUnitsAsc)
    .slice(0, TOP_LIMIT);

  return {
    range: { days, from: range.from.toISOString(), to: range.to.toISOString() },
    totalOrders,
    totalSales,
    averageTicket: totalOrders > 0 ? Math.round(totalSales / totalOrders) : 0,
    averageDailyOrders: Math.round((totalOrders / days) * 10) / 10,
    averageDailySales: Math.round(totalSales / days),
    topSellingProducts,
    leastSellingProducts,
  };
}
