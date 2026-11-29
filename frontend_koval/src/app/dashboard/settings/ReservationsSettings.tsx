'use client';

import React, { useEffect, useState } from 'react';
import { Minus, Plus, Trash2 } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import {
  SettingsCardFooter,
  SettingsCardHeader,
  SettingsFeedback,
  primaryButtonClass,
  settingsCardClass,
  settingsHintClass,
  settingsLabelClass,
} from './settings-ui';
import { useRestaurantPatch, type RestaurantSettings } from './useRestaurantSettings';
import { hasMultipleBranches, useBranches } from './useBranches';

const API_URL = '/api';
type Feedback = { type: 'success' | 'error'; text: string } | null;
export type ReservationMode = 'MANUAL' | 'AUTO';

async function apiErrorMessage(res: Response, fallback: string): Promise<string> {
  const data = await res.json().catch(() => ({}));
  const message = Array.isArray(data.message) ? data.message.join('. ') : data.message;
  return message || fallback;
}

/** Ajustes › Mesas y reservas: activar reservas por WhatsApp y cómo se confirman */
export function ReservationSettingsCard({
  restaurant,
  onSaved,
}: {
  restaurant: RestaurantSettings;
  onSaved: (saved: Partial<RestaurantSettings>) => void;
}) {
  const patchRestaurant = useRestaurantPatch();
  const initial = {
    enabled: Boolean(restaurant.reservationsEnabled),
    mode: (restaurant.reservationMode === 'AUTO' ? 'AUTO' : 'MANUAL') as ReservationMode,
    deposit: restaurant.reservationDepositPercent ?? 0,
  };
  const [enabled, setEnabled] = useState(initial.enabled);
  const [mode, setMode] = useState<ReservationMode>(initial.mode);
  // Texto del campo (puede quedar vacío mientras se escribe); se guarda como entero de 0 a 100
  const [deposit, setDeposit] = useState(String(initial.deposit));
  const depositValue = deposit.trim() === '' ? 0 : Number(deposit);
  const depositValid = Number.isInteger(depositValue) && depositValue >= 0 && depositValue <= 100;
  const [saved, setSaved] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<Feedback>(null);

  const save = async () => {
    setSaving(true);
    setFeedback(null);
    try {
      const res = await patchRestaurant(
        { reservationsEnabled: enabled, reservationMode: mode, reservationDepositPercent: depositValue },
        'No se pudo guardar la configuración de reservas',
      );
      const next = {
        enabled: Boolean(res.reservationsEnabled ?? enabled),
        mode: (res.reservationMode === 'AUTO' ? 'AUTO' : 'MANUAL') as ReservationMode,
        deposit: res.reservationDepositPercent ?? depositValue,
      };
      setSaved(next);
      setDeposit(String(next.deposit));
      onSaved({ reservationsEnabled: next.enabled, reservationMode: next.mode, reservationDepositPercent: next.deposit });
      setFeedback({
        type: 'success',
        text: next.enabled
          ? next.mode === 'AUTO'
            ? 'Reservas activas: se confirman solas dentro del horario si hay mesa libre.'
            : 'Reservas activas: llegan por confirmar a la sección Reservas.'
          : 'Reservas por WhatsApp apagadas.',
      });
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'No se pudo guardar la configuración de reservas' });
    } finally {
      setSaving(false);
    }
  };

  const options: Array<{ value: ReservationMode; label: string; hint: string }> = [
    { value: 'MANUAL', label: 'Confirmación manual (por aprobar)', hint: 'Cada reserva llega por confirmar; tú la apruebas o rechazas y el cliente recibe el aviso por WhatsApp.' },
    { value: 'AUTO', label: 'Automática dentro del horario', hint: 'Se confirma sola si la hora está dentro del horario y hay una mesa libre con sillas suficientes.' },
  ];

  return (
    <section className={settingsCardClass}>
      <SettingsCardHeader
        title="Reservas por WhatsApp"
        description="El asistente toma la fecha, hora, personas y nombre, y recomienda la mesa según sus sillas."
        action={
          <button
            type="button"
            role="switch"
            aria-checked={enabled}
            aria-label="Activar reservas por WhatsApp"
            onClick={() => {
              setEnabled((v) => !v);
              setFeedback(null);
            }}
            className={`relative inline-flex h-8 w-14 shrink-0 cursor-pointer items-center rounded-full border transition ${
              enabled ? 'border-emerald-400 bg-emerald-500' : 'border-slate-600 bg-slate-700'
            }`}
          >
            <span className={`inline-block h-6 w-6 rounded-full bg-white shadow transition-transform ${enabled ? 'translate-x-7' : 'translate-x-1'}`} />
          </button>
        }
      />
      <div className="space-y-3 p-6">
        <SettingsFeedback feedback={feedback} />
        <p className="text-sm text-slate-300">
          <span className="font-semibold">Activar reservas por WhatsApp:</span> {enabled ? 'activadas' : 'apagadas (el bot no toma reservas)'}
        </p>
        <div role="radiogroup" aria-label="Confirmación de reservas" className={`grid gap-2 ${enabled ? '' : 'opacity-60'}`}>
          {options.map((option) => {
            const selected = mode === option.value;
            return (
              <button
                key={option.value}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => {
                  setMode(option.value);
                  setFeedback(null);
                }}
                className={`flex min-h-11 items-start gap-3 rounded-xl border px-4 py-3 text-left transition ${
                  selected ? 'border-emerald-500/50 bg-emerald-500/10' : 'border-slate-800 hover:border-slate-600'
                }`}
              >
                <span aria-hidden className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${selected ? 'border-emerald-400' : 'border-slate-500'}`}>
                  {selected && <span className="h-2 w-2 rounded-full bg-emerald-400" />}
                </span>
                <span>
                  <span className={`block text-sm font-semibold ${selected ? 'text-emerald-300' : 'text-white'}`}>{option.label}</span>
                  <span className="block text-xs text-slate-400">{option.hint}</span>
                </span>
              </button>
            );
          })}
        </div>
        <label className="block max-w-md pt-2">
          <span className={settingsLabelClass}>Porcentaje de adelanto si la reserva incluye comida (%)</span>
          <input
            type="number"
            inputMode="numeric"
            min={0}
            max={100}
            step={5}
            value={deposit}
            onChange={(e) => {
              setDeposit(e.target.value);
              setFeedback(null);
            }}
            aria-invalid={!depositValid}
            className="h-11 w-28 rounded-lg border border-slate-800 bg-slate-950 px-3 text-sm text-white outline-none focus:border-emerald-500"
          />
          <span className={settingsHintClass}>
            {!depositValid
              ? 'Escribe un número entero de 0 a 100.'
              : depositValue > 0
                ? `Si eligen platos al reservar (por persona o para compartir), se pide el ${depositValue} % del subtotal y se envían tus medios de pago.`
                : 'Con 0 no se pide adelanto: la comida pre-ordenada se paga en el local.'}
          </span>
        </label>
      </div>
      <SettingsCardFooter>
        <button
          type="button"
          onClick={save}
          disabled={saving || !depositValid || (enabled === saved.enabled && mode === saved.mode && depositValue === saved.deposit)}
          className={primaryButtonClass}
        >
          {saving ? 'Guardando...' : 'Guardar reservas'}
        </button>
      </SettingsCardFooter>
    </section>
  );
}

export interface DiningTable {
  id: string;
  number: string;
  seats: number;
  label: string | null;
  isActive: boolean;
  branchId: string | null;
}

const inputClass =
  'min-h-11 w-full rounded-lg border border-slate-800 bg-slate-950 px-3 text-sm text-white outline-none transition placeholder-slate-500 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20';

/** Ajustes › Mesas y reservas: mesas con sus sillas y etiqueta (el bot recomienda la que mejor encaja) */
export function TablesCard() {
  const { token, restaurantId } = useAuth();
  const { branches } = useBranches();
  const multiBranch = hasMultipleBranches(branches);
  const base = restaurantId ? `${API_URL}/restaurants/${encodeURIComponent(restaurantId)}/tables` : null;
  const [tables, setTables] = useState<DiningTable[]>([]);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<Feedback>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [draft, setDraft] = useState({ number: '', seats: 4, label: '', branchId: '' });
  const [adding, setAdding] = useState(false);

  const headers = (): Record<string, string> => ({ Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' });

  useEffect(() => {
    if (!base || !token) return;
    let cancelled = false;
    fetch(base, { cache: 'no-store', headers: { Authorization: `Bearer ${token}` } })
      .then(async (res) => {
        if (!res.ok) throw new Error(await apiErrorMessage(res, 'No se pudieron cargar las mesas'));
        return res.json() as Promise<DiningTable[]>;
      })
      .then((data) => {
        if (!cancelled) setTables(data);
      })
      .catch((err: unknown) => {
        if (!cancelled) setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'No se pudieron cargar las mesas' });
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [base, token]);

  const update = async (table: DiningTable, patch: Partial<DiningTable>) => {
    if (!base) return;
    setBusyId(table.id);
    setFeedback(null);
    try {
      const res = await fetch(`${base}/${table.id}`, { method: 'PATCH', headers: headers(), body: JSON.stringify(patch) });
      if (!res.ok) throw new Error(await apiErrorMessage(res, 'No se pudo actualizar la mesa'));
      const updated: DiningTable = await res.json();
      setTables((prev) => prev.map((t) => (t.id === updated.id ? updated : t)));
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'No se pudo actualizar la mesa' });
    } finally {
      setBusyId(null);
    }
  };

  const remove = async (table: DiningTable) => {
    if (!base || !window.confirm(`¿Eliminar la mesa ${table.number}? Sus reservas se conservan sin mesa asignada.`)) return;
    setBusyId(table.id);
    try {
      const res = await fetch(`${base}/${table.id}`, { method: 'DELETE', headers: headers() });
      if (!res.ok) throw new Error(await apiErrorMessage(res, 'No se pudo eliminar la mesa'));
      setTables((prev) => prev.filter((t) => t.id !== table.id));
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'No se pudo eliminar la mesa' });
    } finally {
      setBusyId(null);
    }
  };

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!base) return;
    if (!draft.number.trim()) return setFeedback({ type: 'error', text: 'Escribe el número o nombre de la mesa.' });
    setAdding(true);
    setFeedback(null);
    try {
      const res = await fetch(base, {
        method: 'POST',
        headers: headers(),
        body: JSON.stringify({
          number: draft.number.trim(),
          seats: draft.seats,
          label: draft.label.trim() || null,
          ...(multiBranch && draft.branchId ? { branchId: draft.branchId } : {}),
        }),
      });
      if (!res.ok) throw new Error(await apiErrorMessage(res, 'No se pudo crear la mesa'));
      const created: DiningTable = await res.json();
      setTables((prev) => [...prev, created]);
      setDraft((d) => ({ ...d, number: '', label: '' }));
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'No se pudo crear la mesa' });
    } finally {
      setAdding(false);
    }
  };

  const totalSeats = tables.filter((t) => t.isActive).reduce((sum, t) => sum + t.seats, 0);

  return (
    <section className={settingsCardClass}>
      <SettingsCardHeader
        title="Mesas y sillas"
        description={`El asistente recomienda la mesa cuyas sillas encajan mejor con el grupo (pareja: mesa de 2; familia de 6: mesa de 6). ${
          tables.length ? `${tables.filter((t) => t.isActive).length} mesas activas · ${totalSeats} sillas.` : ''
        }`}
      />
      <div className="space-y-4 p-6">
        <SettingsFeedback feedback={feedback} />
        {loading ? (
          <p className="text-sm text-slate-400">Cargando mesas...</p>
        ) : tables.length === 0 ? (
          <p className="text-sm text-slate-400">Aún no hay mesas. Agrega la primera abajo.</p>
        ) : (
          <ul className="divide-y divide-slate-800 rounded-xl border border-slate-800" aria-label="Mesas del local">
            {tables.map((table) => (
              <li key={table.id} className={`flex flex-wrap items-center gap-3 px-3 py-2.5 ${table.isActive ? '' : 'opacity-60'}`}>
                <span className="w-20 shrink-0 text-sm font-bold text-white">Mesa {table.number}</span>
                <div className="flex items-center rounded-lg border border-slate-700 bg-slate-950" role="group" aria-label={`Sillas de la mesa ${table.number}`}>
                  <button
                    type="button"
                    onClick={() => update(table, { seats: table.seats - 1 })}
                    disabled={busyId === table.id || table.seats <= 1}
                    aria-label={`Quitar una silla a la mesa ${table.number}`}
                    className="flex h-11 w-10 items-center justify-center text-slate-300 hover:text-white disabled:opacity-40"
                  >
                    <Minus className="h-4 w-4" />
                  </button>
                  <span className="w-16 text-center text-sm font-semibold text-white">
                    {table.seats} {table.seats === 1 ? 'silla' : 'sillas'}
                  </span>
                  <button
                    type="button"
                    onClick={() => update(table, { seats: table.seats + 1 })}
                    disabled={busyId === table.id || table.seats >= 50}
                    aria-label={`Agregar una silla a la mesa ${table.number}`}
                    className="flex h-11 w-10 items-center justify-center text-slate-300 hover:text-white disabled:opacity-40"
                  >
                    <Plus className="h-4 w-4" />
                  </button>
                </div>
                <input
                  defaultValue={table.label ?? ''}
                  onBlur={(e) => {
                    const label = e.target.value.trim();
                    if (label !== (table.label ?? '')) void update(table, { label: label || null });
                  }}
                  placeholder="Etiqueta (Pareja, Terraza...)"
                  aria-label={`Etiqueta de la mesa ${table.number}`}
                  maxLength={40}
                  className={`${inputClass} min-w-[10rem] flex-1`}
                />
                {multiBranch && (
                  <select
                    value={table.branchId ?? ''}
                    onChange={(e) => update(table, { branchId: e.target.value || null })}
                    aria-label={`Sede de la mesa ${table.number}`}
                    className={`${inputClass} w-auto`}
                  >
                    <option value="">Cualquier sede</option>
                    {branches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                )}
                <label className="flex min-h-11 items-center gap-2 text-xs text-slate-300">
                  <input type="checkbox" checked={table.isActive} onChange={(e) => update(table, { isActive: e.target.checked })} />
                  Activa
                </label>
                <button
                  type="button"
                  onClick={() => remove(table)}
                  disabled={busyId === table.id}
                  aria-label={`Eliminar la mesa ${table.number}`}
                  className="flex h-11 w-11 items-center justify-center rounded-lg text-slate-500 transition hover:bg-rose-500/10 hover:text-rose-300"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </li>
            ))}
          </ul>
        )}

        <form onSubmit={add} className="grid gap-3 rounded-xl border border-dashed border-slate-700 p-4 sm:grid-cols-[1fr_8rem_1.5fr_auto] sm:items-end">
          <label className="block">
            <span className={settingsLabelClass}>Mesa</span>
            <input value={draft.number} onChange={(e) => setDraft({ ...draft, number: e.target.value })} placeholder="Ej. 5" maxLength={30} className={inputClass} />
          </label>
          <label className="block">
            <span className={settingsLabelClass}>Sillas</span>
            <input
              type="number"
              min={1}
              max={50}
              value={draft.seats}
              onChange={(e) => setDraft({ ...draft, seats: Math.max(1, Math.min(50, Number(e.target.value) || 1)) })}
              className={inputClass}
            />
          </label>
          <label className="block">
            <span className={settingsLabelClass}>Etiqueta (opcional)</span>
            <input value={draft.label} onChange={(e) => setDraft({ ...draft, label: e.target.value })} placeholder="Pareja, Familiar, Terraza" maxLength={40} className={inputClass} />
          </label>
          <button type="submit" disabled={adding} className={`${primaryButtonClass} min-h-11`}>
            {adding ? 'Agregando...' : 'Agregar mesa'}
          </button>
          {multiBranch && (
            <label className="block sm:col-span-4">
              <span className={settingsLabelClass}>Sede</span>
              <select value={draft.branchId} onChange={(e) => setDraft({ ...draft, branchId: e.target.value })} className={inputClass}>
                <option value="">Cualquier sede</option>
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </label>
          )}
        </form>
        <p className={settingsHintClass}>Los QR de mesa se generan en Códigos QR con el mismo número de mesa.</p>
      </div>
    </section>
  );
}
