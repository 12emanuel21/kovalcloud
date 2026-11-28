import React from 'react';
import { formatPrice } from '@/app/menu/[slug]/templates/useMenuLogic';

interface OfferItem {
  price: number;
  compareAtPrice?: number | null;
  isAvailable?: boolean;
}

/** Precio anterior válido (mayor que el actual); si no, null */
export const offerPriceOf = (item: OfferItem): number | null =>
  typeof item.compareAtPrice === 'number' && item.compareAtPrice > item.price ? item.compareAtPrice : null;

/** "-20%" redondeado; si redondea a 0, "Oferta" */
export function offerLabel(item: OfferItem): string | null {
  const before = offerPriceOf(item);
  if (before === null) return null;
  const pct = Math.round((1 - item.price / before) * 100);
  return pct >= 1 ? `-${pct}%` : 'Oferta';
}

/**
 * Oferta en la carta: precio anterior tachado y un badge discreto de ahorro, junto al precio real
 * (que cada plantilla sigue mostrando destacado). Sin oferta o agotado: nada.
 */
export function OfferTag({ item, className = '' }: { item: OfferItem; className?: string }) {
  const before = offerPriceOf(item);
  if (before === null || item.isAvailable === false) return null;
  return (
    <span className={`inline-flex items-center gap-1.5 ${className}`}>
      <span className="text-xs text-sf-muted line-through">
        <span className="sr-only">Antes </span>
        {formatPrice(before)}
      </span>
      <span className="rounded-full bg-sf-primary/10 px-1.5 py-px text-[10px] font-bold text-sf-primary">{offerLabel(item)}</span>
    </span>
  );
}
