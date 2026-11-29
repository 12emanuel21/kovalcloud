import { availableUnits, isLowStock, isSoldOutToday, quantitiesByItem, type StockInfo, type StockShortage } from '../menu-items/stock';

/** Producto del bot con su categoría y su stock diario */
export interface StockMenuItem extends StockInfo {
  id: string;
  name: string;
  price: number;
  category?: { name: string } | null;
}

/**
 * Etiqueta de stock en el INVENTARIO de la IA: "AGOTADO HOY" sin unidades, "Quedan N" con pocas.
 * Productos sin control de unidades: nada (como siempre).
 */
export function stockTag(item: StockInfo): string {
  if (isSoldOutToday(item)) return ' | AGOTADO HOY';
  if (isLowStock(item)) return ` | Quedan ${availableUnits(item)}`;
  return '';
}

/** Líneas del pedido que piden más unidades de las que quedan hoy */
export function lineShortages(lines: Array<{ menuItemId: string; quantity: number }>, menuItems: StockMenuItem[]): StockShortage[] {
  const shortages: StockShortage[] = [];
  for (const [menuItemId, requested] of quantitiesByItem(lines)) {
    const item = menuItems.find((m) => m.id === menuItemId);
    const available = item ? availableUnits(item) : null;
    if (item && available !== null && available < requested) {
      shortages.push({ menuItemId, name: item.name, requested, available });
    }
  }
  return shortages;
}

/** 1 o 2 productos disponibles de la misma categoría, del precio más parecido */
export function sameCategoryAlternatives(menuItemId: string, menuItems: StockMenuItem[], exclude: Set<string> = new Set()): StockMenuItem[] {
  const item = menuItems.find((m) => m.id === menuItemId);
  if (!item) return [];
  const category = item.category?.name ?? null;
  return menuItems
    .filter((m) => m.id !== menuItemId && !exclude.has(m.id) && (m.category?.name ?? null) === category && !isSoldOutToday(m))
    .sort((a, b) => Math.abs(a.price - item.price) - Math.abs(b.price - item.price) || a.name.localeCompare(b.name, 'es'))
    .slice(0, 2);
}

/**
 * Respuesta cuando el pedido trae un producto agotado (o más unidades de las que quedan): disculpa,
 * cuántas quedan y 1 o 2 opciones disponibles de la misma categoría. El pedido no se confirma.
 */
export function buildOutOfStockReply(shortages: StockShortage[], menuItems: StockMenuItem[]): string {
  const exclude = new Set(shortages.map((s) => s.menuItemId));
  const parts = shortages.map((shortage) => {
    const head =
      shortage.available > 0
        ? `De *${shortage.name}* solo nos quedan ${shortage.available} por hoy.`
        : `Lo siento, por hoy se nos terminó *${shortage.name}*.`;
    const alternatives = sameCategoryAlternatives(shortage.menuItemId, menuItems, exclude).map((m) => `*${m.name}*`);
    const offer =
      alternatives.length === 2
        ? ` Te puedo ofrecer ${alternatives[0]} o ${alternatives[1]}.`
        : alternatives.length === 1
          ? ` Te puedo ofrecer ${alternatives[0]}.`
          : '';
    return `${head}${offer}`;
  });
  const anyOffer = parts.some((part) => part.includes('Te puedo ofrecer'));
  return `${parts.join('\n')}\n\n${anyOffer ? '¿Cuál prefieres? Así ajusto tu pedido.' : '¿Quieres cambiarlo por otro producto de la carta?'}`;
}

/** Faltantes de un error OUT_OF_STOCK del motor de stock; null si es otro error */
export function outOfStockItemsOf(error: unknown): StockShortage[] | null {
  const response = (error as { getResponse?: () => unknown })?.getResponse?.() as { code?: string; items?: StockShortage[] } | undefined;
  return response?.code === 'OUT_OF_STOCK' && Array.isArray(response.items) ? response.items : null;
}
