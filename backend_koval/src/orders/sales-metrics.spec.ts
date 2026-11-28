import { Role } from '@prisma/client';
import { OrdersService } from './orders.service';
import { computeSalesMetrics, metricsRange, resolveMetricsDays } from './sales-metrics';

const line = (menuItemId: string, name: string, quantity: number, unitPrice: number) => ({
  menuItemId,
  quantity,
  subtotal: quantity * unitPrice,
  menuItem: { name },
});

const PRODUCTS = [
  { id: 'perro', name: 'Perro' },
  { id: 'burger', name: 'Hamburguesa' },
  { id: 'papas', name: 'Papas' },
  { id: 'limo', name: 'Limonada' },
  { id: 'arepa', name: 'Arepa' },
  { id: 'salchi', name: 'Salchipapa' },
  { id: 'malteada', name: 'Malteada' },
];

const ORDERS = [
  { total: 45000, status: 'DELIVERED', items: [line('perro', 'Perro', 2, 15000), line('papas', 'Papas', 1, 8000), line('limo', 'Limonada', 1, 7000)] },
  { total: 35000, status: 'PENDING', items: [line('burger', 'Hamburguesa', 1, 25000), line('papas', 'Papas', 1, 8000)] },
  { total: 20000, status: 'PREPARING', items: [line('perro', 'Perro', 1, 15000), line('arepa', 'Arepa', 1, 5000)] },
  // Cancelado: no cuenta en nada
  { total: 99000, status: 'CANCELLED', items: [line('malteada', 'Malteada', 9, 11000)] },
  // Producto que ya se borró de la carta: cuenta en más vendidos, no en menos vendidos
  { total: 30000, status: 'DELIVERED', items: [line('viejo', 'Combo viejo', 3, 10000)] },
];

describe('Dashboard · métricas de ventas', () => {
  const range = { from: new Date('2026-11-22T10:00:00Z'), to: new Date('2026-11-28T20:00:00Z') };

  it('más vendidos: top 5 por unidades con ingresos (desempate por ingresos); sin cancelados', () => {
    const metrics = computeSalesMetrics(ORDERS, PRODUCTS, 7, range);
    expect(metrics.topSellingProducts).toEqual([
      { menuItemId: 'perro', name: 'Perro', unitsSold: 3, revenue: 45000 },
      { menuItemId: 'viejo', name: 'Combo viejo', unitsSold: 3, revenue: 30000 },
      { menuItemId: 'papas', name: 'Papas', unitsSold: 2, revenue: 16000 },
      { menuItemId: 'burger', name: 'Hamburguesa', unitsSold: 1, revenue: 25000 },
      { menuItemId: 'limo', name: 'Limonada', unitsSold: 1, revenue: 7000 },
    ]);
    expect(metrics.topSellingProducts.some((p) => p.menuItemId === 'malteada')).toBe(false);
  });

  it('menos vendidos: productos activos, incluidos los que no vendieron nada', () => {
    const metrics = computeSalesMetrics(ORDERS, PRODUCTS, 7, range);
    expect(metrics.leastSellingProducts).toEqual([
      { menuItemId: 'malteada', name: 'Malteada', unitsSold: 0, revenue: 0 },
      { menuItemId: 'salchi', name: 'Salchipapa', unitsSold: 0, revenue: 0 },
      { menuItemId: 'arepa', name: 'Arepa', unitsSold: 1, revenue: 5000 },
      { menuItemId: 'limo', name: 'Limonada', unitsSold: 1, revenue: 7000 },
      { menuItemId: 'burger', name: 'Hamburguesa', unitsSold: 1, revenue: 25000 },
    ]);
  });

  it('ticket promedio y promedios diarios del rango', () => {
    const metrics = computeSalesMetrics(ORDERS, PRODUCTS, 7, range);
    expect(metrics).toMatchObject({
      totalOrders: 4,
      totalSales: 130000,
      averageTicket: 32500,
      averageDailyOrders: 0.6,
      averageDailySales: 18571,
      range: { days: 7, from: range.from.toISOString(), to: range.to.toISOString() },
    });
  });

  it('sin pedidos: todo en cero y los productos activos como menos vendidos', () => {
    const metrics = computeSalesMetrics([], PRODUCTS.slice(0, 2), 30, range);
    expect(metrics).toMatchObject({ totalOrders: 0, totalSales: 0, averageTicket: 0, averageDailyOrders: 0, averageDailySales: 0, topSellingProducts: [] });
    expect(metrics.leastSellingProducts.map((p) => p.unitsSold)).toEqual([0, 0]);
  });

  it('rango: 7, 30 o 90 días de jornada (otro valor: 7), desde el inicio de la jornada', () => {
    expect([resolveMetricsDays('30'), resolveMetricsDays(90), resolveMetricsDays('5'), resolveMetricsDays(undefined)]).toEqual([30, 90, 7, 7]);
    const now = new Date('2026-11-28T20:00:00Z'); // 3:00 p. m. en Colombia
    const { from, to } = metricsRange(7, now);
    expect(to).toBe(now);
    // Jornada desde las 5:00 a. m. (hora del local) de hace 6 días
    expect(from.toISOString()).toBe('2026-11-22T10:00:00.000Z');
  });

  it('el servicio consulta solo el restaurante, el rango y los productos activos', async () => {
    const prisma: any = {
      order: { findMany: jest.fn().mockResolvedValue(ORDERS.slice(0, 2)) },
      menuItem: { findMany: jest.fn().mockResolvedValue(PRODUCTS) },
    };
    const service = new OrdersService(prisma, {} as any, {} as any, {} as any, {} as any);
    const metrics = await service.salesMetrics({ role: Role.OWNER, restaurantId: 'rest-1' }, undefined, '30');
    const orderWhere = prisma.order.findMany.mock.calls[0][0].where;
    expect(orderWhere).toMatchObject({ restaurantId: 'rest-1', status: { not: 'CANCELLED' } });
    expect(orderWhere.createdAt.gte).toBeInstanceOf(Date);
    expect(prisma.menuItem.findMany.mock.calls[0][0].where).toEqual({ restaurantId: 'rest-1', deletedAt: null, isAvailable: true });
    expect(metrics.range.days).toBe(30);
    expect(metrics.totalOrders).toBe(2);
  });
});
