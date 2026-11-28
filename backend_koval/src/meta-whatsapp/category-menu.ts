import { activeCompareAtPrice, discountPercent } from '../menu-items/menu-item-offer';

/** Producto disponible tal como lo carga el bot (con su categoría) */
export interface CategoryMenuItem {
  name: string;
  price: number;
  compareAtPrice?: number | null;
  category?: { name: string } | null;
}

/** Tope de productos en un mensaje: una categoría enorme se completa en la carta web */
export const CATEGORY_MENU_MAX_ITEMS = 25;

const money = (value: number) => `$${Math.round(value).toLocaleString('es-CO')}`;

const normalize = (value: string | null | undefined) =>
  (value ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9ñ]+/g, ' ')
    .trim();

/** "hamburguesas" ~ "hamburguesa", "bebidas" ~ "bebida", "jugos naturales" ~ "jugo natural" */
const singular = (value: string) =>
  value
    .split(' ')
    .map((word) => (word.length > 4 && word.endsWith('es') ? word.slice(0, -2) : word.length > 3 && word.endsWith('s') ? word.slice(0, -1) : word))
    .join(' ');

/**
 * Productos de la categoría que pidió el cliente (la IA devuelve el nombre de la categoría, idealmente
 * exacto): primero la categoría con ese nombre (sin tildes, mayúsculas ni plurales); si no, una
 * categoría que lo contenga; si no, los productos cuyo nombre lo contiene ("salchipapas" dentro de
 * "Comidas rápidas"). Sin coincidencias: null.
 */
export function findCategoryItems<T extends CategoryMenuItem>(
  items: T[],
  spoken: string | null | undefined,
): { category: string; items: T[] } | null {
  const said = singular(normalize(spoken));
  if (!said) return null;
  const categoryOf = (item: T) => item.category?.name?.trim() ?? '';
  const categories = [...new Set(items.map(categoryOf).filter(Boolean))];

  const category =
    categories.find((name) => singular(normalize(name)) === said) ??
    categories.find((name) => {
      const value = singular(normalize(name));
      return value.includes(said) || said.includes(value);
    });
  if (category) return { category, items: items.filter((item) => categoryOf(item) === category) };

  const byName = items.filter((item) => singular(normalize(item.name)).includes(said));
  return byName.length > 0 ? { category: spoken!.trim(), items: byName } : null;
}

/** "• Hamburguesa Doble — ~$30.000~ *$25.000* (-17%)": el precio anterior tachado si hay oferta */
function itemLine(item: CategoryMenuItem): string {
  const before = activeCompareAtPrice(item);
  if (before === null) return `• ${item.name} — ${money(item.price)}`;
  return `• ${item.name} — ~${money(before)}~ *${money(item.price)}* (-${discountPercent(item)}%)`;
}

/**
 * Listado en texto limpio de una categoría (solo productos disponibles, del más barato al más caro)
 * con el enlace a la carta web al final, por si el cliente prefiere ver fotos y pedir ahí.
 */
export function buildCategoryMenuMessage(category: string, items: CategoryMenuItem[], menuUrl: string): string | null {
  if (items.length === 0) return null;
  const sorted = [...items].sort((a, b) => a.price - b.price || a.name.localeCompare(b.name, 'es'));
  const shown = sorted.slice(0, CATEGORY_MENU_MAX_ITEMS);
  const more = sorted.length - shown.length;
  return [
    `*${category}*`,
    ...shown.map(itemLine),
    ...(more > 0 ? [`…y ${more} más en la carta.`] : []),
    '',
    `📲 Si prefieres ver fotos y pedir desde ahí: ${menuUrl}`,
  ].join('\n');
}
