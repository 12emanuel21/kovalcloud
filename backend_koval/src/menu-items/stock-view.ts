import { availableUnits, isSoldOutToday, type StockInfo } from './stock';

/**
 * Producto para la carta pública: sin unidades hoy se ve agotado (isAvailable = false, soldOutToday)
 * y stockQuantity solo se expone si controla unidades (el carrito no deja pasar de ahí).
 */
export function publicStockView<T extends StockInfo & { isAvailable: boolean }>(item: T): T & { soldOutToday: boolean } {
  const soldOutToday = isSoldOutToday(item);
  return {
    ...item,
    isAvailable: item.isAvailable && !soldOutToday,
    stockQuantity: availableUnits(item),
    soldOutToday,
  };
}
