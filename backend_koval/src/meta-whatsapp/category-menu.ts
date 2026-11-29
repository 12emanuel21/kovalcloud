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
 * ¿Es la misma categoría? Sin tildes, mayúsculas ni plurales, o una contiene a la otra por palabras
 * completas ("Perros" ~ "Perros calientes"; "Papas" NO coincide con "Salchipapas").
 */
export function sameCategory(a: string | null | undefined, b: string | null | undefined): boolean {
  const left = singular(normalize(a));
  const right = singular(normalize(b));
  if (!left || !right) return false;
  if (left === right) return true;
  const [short, long] = left.length <= right.length ? [left, right] : [right, left];
  const words = new Set(long.split(' '));
  return short.split(' ').every((word) => words.has(word));
}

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

/** Emojis según la categoría (1 o 2, sin saturar); sin coincidencia, uno genérico de comida */
const CATEGORY_EMOJIS: Array<[RegExp, string]> = [
  [/salchipapa/, '🍟🌭'],
  [/perro|hot ?dog/, '🌭'],
  [/hamburgues|burger/, '🍔'],
  [/pizza/, '🍕'],
  [/alita|pollo|broaster|nugget/, '🍗'],
  [/papa|acompanamiento|entrada/, '🍟'],
  [/arepa/, '🫓'],
  [/empanada/, '🥟'],
  [/taco|mexican/, '🌮'],
  [/burrito|wrap/, '🌯'],
  [/sandwich|sanduche|sub/, '🥪'],
  [/ensalada|saludable|vegetarian/, '🥗'],
  [/sushi|roll/, '🍣'],
  [/mariscos?|pescado|ceviche|camaron/, '🦐'],
  [/carne|parrilla|asado|costilla|picada/, '🥩'],
  [/desayuno|huevo/, '🍳'],
  [/pasta|lasana/, '🍝'],
  [/postre|torta|dulce|brownie|waffle/, '🍰'],
  [/helado|malteada/, '🍨'],
  [/cafe|tinto|capuchino/, '☕'],
  [/cerveza|coctel|licor/, '🍺'],
  [/bebida|gaseosa|jugo|limonada|soda|refresco|agua|(^| )te /, '🥤'],
  [/combo|promo/, '🎉'],
];

/** "🍟🌭" para Salchipapas, "🍔" para Hamburguesas, "🍽️" si no se reconoce */
export function categoryEmoji(category: string): string {
  const value = `${normalize(category)} `;
  return CATEGORY_EMOJIS.find(([pattern]) => pattern.test(value))?.[1] ?? '🍽️';
}

/** Cierre por defecto del listado: invita a elegir */
export const CATEGORY_MENU_CLOSING = '¿Cuál se te antoja? Dime y te lo agrego al pedido 😉';

export interface CategoryMenuOptions {
  /** Gancho promocional (ON_CATEGORY) que va antes del listado */
  promotion?: string | null;
  /** Lo que la IA quiere decir después del listado (ej. el siguiente paso del pedido); si no, el cierre por defecto */
  followUp?: string | null;
}

/**
 * Listado animado de una categoría (solo productos disponibles, del más barato al más caro):
 * introducción con emojis según la categoría, viñetas con los precios exactos de la BD (el anterior
 * tachado si hay oferta), un cierre corto invitando a elegir y el enlace a la carta web al final.
 */
export function buildCategoryMenuMessage(
  category: string,
  items: CategoryMenuItem[],
  menuUrl: string,
  options: CategoryMenuOptions = {},
): string | null {
  if (items.length === 0) return null;
  const sorted = [...items].sort((a, b) => a.price - b.price || a.name.localeCompare(b.name, 'es'));
  const shown = sorted.slice(0, CATEGORY_MENU_MAX_ITEMS);
  const more = sorted.length - shown.length;
  const title = category.replace(/\s+/g, ' ').trim().toLocaleUpperCase('es-CO');
  const promotion = options.promotion?.trim();
  return [
    ...(promotion ? [promotion, ''] : []),
    `¡Claro que sí! 😋 Aquí tienes nuestras deliciosas opciones de *${title}* ${categoryEmoji(category)}:`,
    '',
    ...shown.map(itemLine),
    ...(more > 0 ? [`…y ${more} más en la carta.`] : []),
    '',
    options.followUp?.trim() || CATEGORY_MENU_CLOSING,
    `📲 Si prefieres ver fotos y pedir desde ahí: ${menuUrl}`,
  ].join('\n');
}

/**
 * Lo que la IA escribió junto al listado, sin su frase de introducción ("Claro, estas son nuestras
 * hamburguesas:"), que el listado ya trae. Queda solo una pregunta de seguimiento (el siguiente paso
 * del pedido); una frase de cortesía sin pregunta ("Claro.") se descarta y va el cierre por defecto.
 */
export function categoryFollowUp(aiText: string | null | undefined): string | null {
  const rest = (aiText ?? '')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line && !line.endsWith(':'))
    .join('\n')
    .trim();
  return rest.includes('?') ? rest : null;
}
