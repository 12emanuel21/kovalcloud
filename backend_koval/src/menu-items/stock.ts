import { ConflictException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';

/**
 * Stock diario por unidades (MenuItem.trackStock). Sin trackStock el producto es ilimitado, como
 * siempre. Con trackStock, cada pedido descuenta sus unidades de forma atómica (UPDATE condicionado:
 * nunca queda negativo aunque lleguen dos pedidos a la vez) y al cancelarlo se devuelven.
 */

/** Lo mínimo de un producto para decidir su stock */
export interface StockInfo {
  trackStock?: boolean | null;
  stockQuantity?: number | null;
  lowStockThreshold?: number | null;
}

export const DEFAULT_LOW_STOCK_THRESHOLD = 3;

/** Unidades que se pueden vender hoy: null = ilimitado */
export const availableUnits = (item: StockInfo): number | null =>
  item.trackStock ? Math.max(0, item.stockQuantity ?? 0) : null;

/** Agotado por hoy: controla unidades y no le quedan */
export const isSoldOutToday = (item: StockInfo): boolean => availableUnits(item) === 0;

/** Quedan pocas (incluye agotado): stock <= umbral */
export const isLowStock = (item: StockInfo): boolean => {
  const units = availableUnits(item);
  return units !== null && units <= (item.lowStockThreshold ?? DEFAULT_LOW_STOCK_THRESHOLD);
};

export interface StockLine {
  menuItemId: string;
  quantity: number;
}

/** Producto sin unidades suficientes para el pedido */
export interface StockShortage {
  menuItemId: string;
  name: string;
  requested: number;
  available: number;
}

/** Estado del producto tras descontar: alimenta las alertas del panel */
export interface StockLevel {
  menuItemId: string;
  name: string;
  stockQuantity: number;
  lowStockThreshold: number;
}

/** Suma cantidades por producto (el mismo plato puede venir en dos líneas) */
export function quantitiesByItem(lines: StockLine[]): Map<string, number> {
  const totals = new Map<string, number>();
  for (const line of lines) totals.set(line.menuItemId, (totals.get(line.menuItemId) ?? 0) + line.quantity);
  return totals;
}

/** Error estructurado: qué productos se agotaron y cuántas unidades quedan de cada uno */
export function outOfStockError(shortages: StockShortage[]): ConflictException {
  const names = shortages.map((s) => (s.available > 0 ? `${s.name} (quedan ${s.available})` : `${s.name} (agotado)`));
  return new ConflictException({
    statusCode: 409,
    error: 'Conflict',
    code: 'OUT_OF_STOCK',
    message:
      shortages.length === 1
        ? `No hay unidades suficientes de ${names[0]}. Ajusta la cantidad o elige otro producto.`
        : `No hay unidades suficientes de: ${names.join(', ')}. Ajusta las cantidades o elige otros productos.`,
    items: shortages,
  });
}

type StockTx = Pick<Prisma.TransactionClient, 'menuItem'>;

/**
 * Descuenta dentro de la transacción las unidades de los productos con trackStock. Cada descuento es
 * un UPDATE ... WHERE stockQuantity >= cantidad: si otro pedido se llevó las unidades, no se descuenta.
 * Si a algún producto no le alcanza, lanza OUT_OF_STOCK con todos los faltantes (la transacción se
 * revierte entera). Devuelve el nivel de cada producto descontado y los ids que reservaron stock.
 */
export async function reserveStock(
  tx: StockTx,
  restaurantId: string,
  lines: StockLine[],
): Promise<{ reservedIds: Set<string>; levels: StockLevel[] }> {
  const totals = quantitiesByItem(lines);
  const tracked = await tx.menuItem.findMany({
    where: { id: { in: [...totals.keys()] }, restaurantId, trackStock: true },
    select: { id: true, name: true },
  });
  if (tracked.length === 0) return { reservedIds: new Set(), levels: [] };

  const shortages: StockShortage[] = [];
  for (const item of tracked) {
    const quantity = totals.get(item.id)!;
    const { count } = await tx.menuItem.updateMany({
      where: { id: item.id, trackStock: true, stockQuantity: { gte: quantity } },
      data: { stockQuantity: { decrement: quantity } },
    });
    if (count === 0) {
      const current = await tx.menuItem.findUnique({ where: { id: item.id }, select: { stockQuantity: true } });
      shortages.push({ menuItemId: item.id, name: item.name, requested: quantity, available: Math.max(0, current?.stockQuantity ?? 0) });
    }
  }
  if (shortages.length > 0) throw outOfStockError(shortages);

  const after = await tx.menuItem.findMany({
    where: { id: { in: tracked.map((item) => item.id) } },
    select: { id: true, name: true, stockQuantity: true, lowStockThreshold: true },
  });
  return {
    reservedIds: new Set(tracked.map((item) => item.id)),
    levels: after.map((item) => ({
      menuItemId: item.id,
      name: item.name,
      stockQuantity: item.stockQuantity ?? 0,
      lowStockThreshold: item.lowStockThreshold ?? DEFAULT_LOW_STOCK_THRESHOLD,
    })),
  };
}

/**
 * Devuelve las unidades de las líneas que sí descontaron stock (stockReserved) y las marca como
 * devueltas: cancelar dos veces no suma dos veces. Un producto que dejó de controlar unidades no se toca.
 */
export async function releaseStock(
  tx: Pick<Prisma.TransactionClient, 'menuItem' | 'orderItem'>,
  orderId: string,
  items: Array<{ menuItemId: string; quantity: number; stockReserved?: boolean | null }>,
): Promise<void> {
  const reserved = items.filter((item) => item.stockReserved);
  if (reserved.length === 0) return;
  for (const [menuItemId, quantity] of quantitiesByItem(reserved)) {
    await tx.menuItem.updateMany({
      where: { id: menuItemId, trackStock: true },
      data: { stockQuantity: { increment: quantity } },
    });
  }
  await tx.orderItem.updateMany({ where: { orderId, stockReserved: true }, data: { stockReserved: false } });
}

/** Alertas del panel: agotado (0) o quedan pocas (<= umbral) */
export function stockAlertsOf(levels: StockLevel[]): Array<StockLevel & { status: 'OUT_OF_STOCK' | 'LOW_STOCK' }> {
  return levels
    .filter((level) => level.stockQuantity <= level.lowStockThreshold)
    .map((level) => ({ ...level, status: level.stockQuantity <= 0 ? ('OUT_OF_STOCK' as const) : ('LOW_STOCK' as const) }));
}
