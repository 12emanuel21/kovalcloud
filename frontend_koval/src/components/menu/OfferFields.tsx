'use client';

import React from 'react';

const money = (value: number) => `$${value.toLocaleString('es-CO')}`;

/** Error del precio anterior frente al precio actual; null si está vacío o es válido */
export function compareAtPriceError(price: number | '', compareAt: number | ''): string | null {
  if (compareAt === '') return null;
  if (Number.isNaN(Number(compareAt)) || Number(compareAt) < 0) return 'Ingresa un precio anterior válido.';
  if (price !== '' && Number(compareAt) <= Number(price)) {
    return 'El precio anterior debe ser mayor que el precio actual (déjalo vacío si no está en oferta).';
  }
  return null;
}

/** % de ahorro de la oferta; null si no aplica */
export function offerPercent(price: number | '', compareAt: number | ''): number | null {
  if (price === '' || compareAt === '' || Number(compareAt) <= Number(price) || Number(compareAt) <= 0) return null;
  return Math.round((1 - Number(price) / Number(compareAt)) * 100);
}

interface OfferFieldsProps {
  price: number | '';
  compareAt: number | '';
  onCompareAtChange: (value: number | '') => void;
  recommended: boolean;
  onRecommendedChange: (value: boolean) => void;
  disabled?: boolean;
}

/**
 * Oferta y recomendado del producto (Gestión de Menú): el precio anterior se ve tachado en la carta
 * con el % de ahorro, y el recomendado es lo que el asistente puede sugerir por WhatsApp.
 */
export function OfferFields({ price, compareAt, onCompareAtChange, recommended, onRecommendedChange, disabled }: OfferFieldsProps) {
  const error = compareAtPriceError(price, compareAt);
  const pct = offerPercent(price, compareAt);

  return (
    <div className="space-y-3">
      <div>
        <label className="mb-1.5 block text-xs font-medium text-slate-300">
          Precio anterior (para mostrar descuento tachado) <span className="text-slate-500">· opcional</span>
        </label>
        <div className="relative">
          <span className="absolute left-3.5 top-2.5 text-sm font-semibold text-slate-500">$</span>
          <input
            type="number"
            value={compareAt}
            onChange={(e) => onCompareAtChange(e.target.value === '' ? '' : Number(e.target.value))}
            placeholder="30000"
            min="0"
            step="100"
            disabled={disabled}
            aria-invalid={Boolean(error)}
            className={`w-full rounded-xl border bg-slate-950 py-2.5 pl-8 pr-3.5 text-sm text-white placeholder-slate-500 outline-none transition focus:ring-1 ${
              error ? 'border-rose-500/60 focus:border-rose-500 focus:ring-rose-500' : 'border-slate-800 focus:border-blue-500 focus:ring-blue-500'
            }`}
          />
        </div>
        {error ? (
          <p className="mt-1 text-[11px] text-rose-400">{error}</p>
        ) : pct !== null ? (
          <p className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-400" aria-live="polite">
            En la carta se verá:
            <span className="text-slate-500 line-through">{money(Number(compareAt))}</span>
            <span className="font-bold text-emerald-400">{money(Number(price))}</span>
            <span className="rounded-full bg-emerald-500/15 px-1.5 py-px font-bold text-emerald-300">{pct >= 1 ? `-${pct}%` : 'Oferta'}</span>
          </p>
        ) : (
          <p className="mt-1 text-[11px] text-slate-500">Déjalo vacío si el producto no está en oferta.</p>
        )}
      </div>

      <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-950/60 p-3">
        <div>
          <p className="text-xs font-semibold text-white">Producto recomendado por el asistente</p>
          <p className="text-[11px] text-slate-400">El bot de WhatsApp puede sugerirlo al armar un pedido (Ajustes › Asistente).</p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={recommended}
          aria-label="Producto recomendado por el asistente"
          onClick={() => onRecommendedChange(!recommended)}
          disabled={disabled}
          className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer items-center rounded-full border transition disabled:opacity-60 ${
            recommended ? 'border-emerald-400 bg-emerald-500' : 'border-slate-600 bg-slate-700'
          }`}
        >
          <span className={`inline-block h-5 w-5 rounded-full bg-white shadow transition-transform ${recommended ? 'translate-x-6' : 'translate-x-1'}`} />
        </button>
      </div>
    </div>
  );
}
