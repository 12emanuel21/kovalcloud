import { BadRequestException } from '@nestjs/common';

/**
 * Precio anterior (oferta): solo tiene sentido si es mayor que el precio actual, porque se muestra
 * tachado junto al precio real. null o vacío quita la oferta.
 */
export function assertCompareAtPrice(price: number, compareAtPrice: number | null | undefined): void {
  if (compareAtPrice === null || compareAtPrice === undefined) return;
  if (!(compareAtPrice > price)) {
    throw new BadRequestException(
      'El precio anterior debe ser mayor que el precio actual (déjalo vacío si el producto no está en oferta).',
    );
  }
}

/** Precio anterior válido para mostrar (oferta vigente); si no, null */
export const activeCompareAtPrice = (item: { price: number; compareAtPrice?: number | null }): number | null =>
  typeof item.compareAtPrice === 'number' && item.compareAtPrice > item.price ? item.compareAtPrice : null;

/** % de ahorro redondeado ("-20%"); null sin oferta */
export function discountPercent(item: { price: number; compareAtPrice?: number | null }): number | null {
  const before = activeCompareAtPrice(item);
  if (before === null) return null;
  return Math.round((1 - item.price / before) * 100);
}
