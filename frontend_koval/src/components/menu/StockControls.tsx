'use client';

import { usePermission } from '@/hooks/usePermission';
import React, { useState } from 'react';
import { Minus, Plus, X } from 'lucide-react';

const API_URL = '/api';
export const DEFAULT_LOW_STOCK_THRESHOLD = 3;

/** Campos de stock diario de un producto (MenuItem) */
export interface StockFields {
  id: string;
  name: string;
  trackStock?: boolean;
  stockQuantity?: number | null;
  lowStockThreshold?: number;
}

async function apiErrorMessage(res: Response, fallback: string): Promise<string> {
  const data = await res.json().catch(() => ({}));
  const message = Array.isArray(data.message) ? data.message.join('. ') : data.message;
  return message || fallback;
}

/** PATCH /menu-items/:id/stock (dueño o cocina) */
export async function patchStock(
  itemId: string,
  body: { trackStock?: boolean; stockQuantity?: number; lowStockThreshold?: number; delta?: number },
  token: string | null,
): Promise<StockFields> {
  const currentToken = token || (typeof window !== 'undefined' ? localStorage.getItem('koval_token') : null);
  const res = await fetch(`${API_URL}/menu-items/${encodeURIComponent(itemId)}/stock`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${currentToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(await apiErrorMessage(res, 'No se pudo actualizar el stock'));
  return res.json();
}

const parseUnits = (value: string) => {
  const units = Number(value);
  return value.trim() !== '' && Number.isInteger(units) && units >= 0 && units <= 100_000 ? units : null;
};

/**
 * Stock del día en la lista de Gestión de Menú, sin abrir el formulario (hora pico):
 * activar con la cantidad de hoy, -1 / +1 (atómicos en el backend), escribir la cantidad o quitar el control.
 */
export function StockQuickControls({
  item,
  token,
  onUpdated,
}: {
  item: StockFields;
  token: string | null;
  onUpdated: (updated: StockFields) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [enabling, setEnabling] = useState(false);
  const [draft, setDraft] = useState<string | null>(null);
  // Ajustar stock exige inventory.manage; sin él no se muestran los controles
  const canManageStock = usePermission('inventory.manage');

  const run = async (body: Parameters<typeof patchStock>[1]) => {
    setBusy(true);
    setError(null);
    try {
      onUpdated(await patchStock(item.id, body, token));
      setDraft(null);
      setEnabling(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo actualizar el stock');
    } finally {
      setBusy(false);
    }
  };

  if (!canManageStock) return null;

  if (!item.trackStock) {
    return enabling ? (
      <form
        className="flex flex-wrap items-center gap-1.5"
        onSubmit={(e) => {
          e.preventDefault();
          const units = parseUnits(draft ?? '');
          if (units === null) return setError('Escribe cuántas unidades hay hoy.');
          void run({ trackStock: true, stockQuantity: units });
        }}
      >
        <input
          type="number"
          min={0}
          inputMode="numeric"
          autoFocus
          value={draft ?? ''}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="¿Cuántas hoy?"
          aria-label={`Unidades de ${item.name} disponibles hoy`}
          className="h-9 w-28 rounded-lg border border-slate-700 bg-slate-950 px-2 text-xs text-white outline-none focus:border-emerald-500"
        />
        <button type="submit" disabled={busy} className="h-9 rounded-lg bg-emerald-600 px-3 text-xs font-bold text-white disabled:opacity-50">
          Activar
        </button>
        <button
          type="button"
          onClick={() => {
            setEnabling(false);
            setError(null);
          }}
          className="h-9 rounded-lg px-2 text-xs text-slate-400 hover:text-slate-200"
        >
          Cancelar
        </button>
        {error && <span className="w-full text-[11px] text-rose-400">{error}</span>}
      </form>
    ) : (
      <button
        type="button"
        onClick={() => setEnabling(true)}
        className="inline-flex min-h-9 items-center rounded-lg border border-dashed border-slate-700 px-2.5 text-[11px] font-semibold text-slate-400 transition hover:border-slate-500 hover:text-slate-200"
        title="Controlar unidades disponibles hoy"
      >
        📦 Controlar unidades hoy
      </button>
    );
  }

  const units = Math.max(0, item.stockQuantity ?? 0);
  const threshold = item.lowStockThreshold ?? DEFAULT_LOW_STOCK_THRESHOLD;
  const soldOut = units === 0;
  const low = !soldOut && units <= threshold;

  return (
    <div className="space-y-1">
      <div className="flex flex-wrap items-center gap-1.5">
        <span
          className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${
            soldOut
              ? 'border-rose-500/30 bg-rose-500/10 text-rose-300'
              : low
                ? 'border-amber-500/30 bg-amber-500/10 text-amber-300'
                : 'border-slate-700 bg-slate-900 text-slate-300'
          }`}
        >
          {soldOut ? 'Agotado por stock' : low ? 'Quedan pocas' : 'Hoy'}
        </span>
        <div className="flex items-center rounded-lg border border-slate-700 bg-slate-950" role="group" aria-label={`Unidades de ${item.name} hoy`}>
          <button
            type="button"
            onClick={() => void run({ delta: -1 })}
            disabled={busy || soldOut}
            aria-label={`Restar una unidad de ${item.name}`}
            className="flex h-9 w-9 items-center justify-center text-slate-300 transition hover:text-white disabled:opacity-40"
          >
            <Minus className="h-3.5 w-3.5" />
          </button>
          <input
            type="number"
            min={0}
            inputMode="numeric"
            value={draft ?? String(units)}
            onChange={(e) => setDraft(e.target.value)}
            onFocus={(e) => e.target.select()}
            onBlur={() => {
              if (draft === null) return;
              const next = parseUnits(draft);
              if (next === null || next === units) return setDraft(null);
              void run({ stockQuantity: next });
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
              if (e.key === 'Escape') setDraft(null);
            }}
            aria-label={`Unidades de ${item.name} disponibles hoy`}
            className="h-9 w-14 border-x border-slate-700 bg-transparent text-center font-mono text-sm font-bold text-white outline-none [appearance:textfield] focus:bg-slate-900 [&::-webkit-inner-spin-button]:appearance-none"
          />
          <button
            type="button"
            onClick={() => void run({ delta: 1 })}
            disabled={busy}
            aria-label={`Sumar una unidad de ${item.name}`}
            className="flex h-9 w-9 items-center justify-center text-slate-300 transition hover:text-white disabled:opacity-40"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
        </div>
        <button
          type="button"
          onClick={() => void run({ trackStock: false })}
          disabled={busy}
          title="Dejar de controlar unidades (vuelve a ilimitado)"
          aria-label={`Dejar de controlar unidades de ${item.name}`}
          className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 transition hover:bg-slate-800 hover:text-slate-200"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
      {error && <p className="text-[11px] text-rose-400">{error}</p>}
    </div>
  );
}

/** Formulario de crear/editar: activar el control, cantidad de hoy y aviso de pocas unidades */
export function StockFormFields({
  trackStock,
  onTrackStockChange,
  quantity,
  onQuantityChange,
  threshold,
  onThresholdChange,
  disabled,
}: {
  trackStock: boolean;
  onTrackStockChange: (value: boolean) => void;
  quantity: number | '';
  onQuantityChange: (value: number | '') => void;
  threshold: number | '';
  onThresholdChange: (value: number | '') => void;
  disabled?: boolean;
}) {
  const inputClass =
    'w-full rounded-xl border border-slate-800 bg-slate-950 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 outline-none transition focus:border-blue-500 focus:ring-1 focus:ring-blue-500';
  return (
    <div className="space-y-3 rounded-xl border border-slate-800 bg-slate-950/60 p-3">
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="text-xs font-semibold text-white">Controlar unidades disponibles hoy</p>
          <p className="text-[11px] text-slate-400">Cada pedido descuenta unidades; en 0 se marca agotado en la carta y el bot ofrece otra opción.</p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={trackStock}
          aria-label="Controlar unidades disponibles hoy"
          onClick={() => onTrackStockChange(!trackStock)}
          disabled={disabled}
          className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer items-center rounded-full border transition disabled:opacity-60 ${
            trackStock ? 'border-emerald-400 bg-emerald-500' : 'border-slate-600 bg-slate-700'
          }`}
        >
          <span className={`inline-block h-5 w-5 rounded-full bg-white shadow transition-transform ${trackStock ? 'translate-x-6' : 'translate-x-1'}`} />
        </button>
      </div>
      {trackStock && (
        <div className="grid grid-cols-2 gap-3">
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-slate-300">Unidades hoy</span>
            <input
              type="number"
              min={0}
              inputMode="numeric"
              value={quantity}
              onChange={(e) => onQuantityChange(e.target.value === '' ? '' : Number(e.target.value))}
              placeholder="Ej. 24"
              disabled={disabled}
              className={inputClass}
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-slate-300">Avisar cuando queden</span>
            <input
              type="number"
              min={0}
              inputMode="numeric"
              value={threshold}
              onChange={(e) => onThresholdChange(e.target.value === '' ? '' : Number(e.target.value))}
              placeholder={String(DEFAULT_LOW_STOCK_THRESHOLD)}
              disabled={disabled}
              className={inputClass}
            />
          </label>
        </div>
      )}
    </div>
  );
}

/** Validación del formulario: null si está bien */
export function stockFormError(trackStock: boolean, quantity: number | '', threshold: number | ''): string | null {
  if (!trackStock) return null;
  if (quantity === '' || !Number.isInteger(Number(quantity)) || Number(quantity) < 0) return 'Escribe cuántas unidades hay hoy (0 o más).';
  if (threshold !== '' && (!Number.isInteger(Number(threshold)) || Number(threshold) < 0)) return 'El aviso de pocas unidades debe ser 0 o más.';
  return null;
}
