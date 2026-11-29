'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, CalendarDays, Check, ChevronDown, Loader2, Minus, Plus, Trash2, Users } from 'lucide-react';
import { RESTAURANT_TIMEZONE } from '@/lib/business-hours';

const API_URL = '/api';

export interface ReservableProduct {
  id: string;
  name: string;
  price: number;
  category: string;
}

interface ReservationOptions {
  restaurant: { name: string; slug: string; logoUrl: string | null };
  mode: 'MANUAL' | 'AUTO';
  depositPercent: number;
  branches: Array<{ id: string; name: string; address: string | null }>;
  tables: Array<{ id: string; number: string; seats: number; label: string | null }>;
  past: boolean;
}

interface ReservationResult {
  status: 'CONFIRMED' | 'PENDING';
  depositAmount: number;
  depositPercent: number;
  preOrderSubtotal: number;
  paymentDetails: string | null;
  message: string;
}

const money = (value: number) => `$${Math.round(value).toLocaleString('es-CO')}`;
const todayLocal = () => new Date().toLocaleDateString('en-CA', { timeZone: RESTAURANT_TIMEZONE });

async function apiErrorMessage(res: Response, fallback: string): Promise<string> {
  const data = await res.json().catch(() => ({}));
  const message = Array.isArray(data.message) ? data.message.join('. ') : data.message;
  return message || fallback;
}

/** "*negrita*" de WhatsApp */
function WhatsAppText({ text }: { text: string }) {
  return (
    <>
      {text.split(/(\*[^*\n]+\*)/g).map((part, i) =>
        /^\*[^*\n]+\*$/.test(part) ? <strong key={i}>{part.slice(1, -1)}</strong> : <React.Fragment key={i}>{part}</React.Fragment>,
      )}
    </>
  );
}

const inputClass =
  'h-12 w-full rounded-xl border border-slate-300 bg-white px-3.5 text-base text-slate-900 outline-none transition focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/20';
const labelClass = 'mb-1.5 block text-sm font-semibold text-slate-700';

function ProductSelect({
  products,
  value,
  onChange,
  label,
  emptyLabel,
}: {
  products: ReservableProduct[];
  value: string;
  onChange: (id: string) => void;
  label: string;
  emptyLabel: string;
}) {
  const categories = useMemo(() => [...new Set(products.map((p) => p.category))], [products]);
  return (
    <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} className={inputClass}>
      <option value="">{emptyLabel}</option>
      {categories.map((category) => (
        <optgroup key={category} label={category}>
          {products
            .filter((p) => p.category === category)
            .map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} — {money(p.price)}
              </option>
            ))}
        </optgroup>
      ))}
    </select>
  );
}

/**
 * Formulario público de reserva: sede, fecha, hora, personas y mesa libre; y opcionalmente lo que van a
 * comer (platos para compartir y/o uno por puesto), con el subtotal y el adelanto en vivo. Los precios
 * que se cobran los recalcula el backend con el menú.
 */
export function ReserveForm({
  slug,
  restaurantName,
  logoUrl,
  reservationsEnabled,
  products,
}: {
  slug: string;
  restaurantName: string;
  logoUrl: string | null;
  reservationsEnabled: boolean;
  products: ReservableProduct[];
}) {
  const [options, setOptions] = useState<ReservationOptions | null>(null);
  const [loadingTables, setLoadingTables] = useState(false);
  const [branchId, setBranchId] = useState('');
  const [date, setDate] = useState(todayLocal);
  const [time, setTime] = useState('');
  const [partySize, setPartySize] = useState(2);
  const [tableId, setTableId] = useState('');
  const [preOrderOpen, setPreOrderOpen] = useState(false);
  const [shared, setShared] = useState<Array<{ key: number; menuItemId: string; quantity: number }>>([]);
  const [seatChoices, setSeatChoices] = useState<Record<number, { name: string; menuItemId: string }>>({});
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ReservationResult | null>(null);

  const multiBranch = (options?.branches.length ?? 0) > 1;
  const ready = Boolean(date && time && partySize > 0 && (!multiBranch || branchId));

  // Opciones (sedes y % de adelanto) y, con fecha/hora/personas, las mesas libres de esa franja
  useEffect(() => {
    if (!reservationsEnabled) return;
    let cancelled = false;
    const params = new URLSearchParams();
    if (date && time) {
      params.set('date', date);
      params.set('time', time);
      params.set('partySize', String(partySize));
    }
    if (branchId) params.set('branchId', branchId);
    const timer = setTimeout(() => {
      setLoadingTables(true);
      fetch(`${API_URL}/public/menu/${encodeURIComponent(slug)}/reservation-options?${params}`, { cache: 'no-store' })
        .then(async (res) => {
          if (!res.ok) throw new Error(await apiErrorMessage(res, 'No se pudieron cargar las mesas'));
          return res.json() as Promise<ReservationOptions>;
        })
        .then((data) => {
          if (cancelled) return;
          setOptions(data);
          // La mesa elegida ya no está libre (o no alcanza): que el restaurante asigne la mejor
          setTableId((current) => (data.tables.some((t) => t.id === current) ? current : ''));
          setError(null);
        })
        .catch((err: unknown) => {
          if (!cancelled) setError(err instanceof Error ? err.message : 'No se pudieron cargar las mesas');
        })
        .finally(() => {
          if (!cancelled) setLoadingTables(false);
        });
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [slug, reservationsEnabled, date, time, partySize, branchId]);

  const selectedTable = options?.tables.find((t) => t.id === tableId) ?? null;
  // Un puesto por silla de la mesa elegida (sin mesa: uno por persona)
  const seatCount = selectedTable?.seats ?? partySize;
  const priceOf = (id: string) => products.find((p) => p.id === id)?.price ?? 0;
  const subtotal =
    shared.reduce((sum, line) => sum + (line.menuItemId ? priceOf(line.menuItemId) * line.quantity : 0), 0) +
    Array.from({ length: seatCount }, (_, i) => seatChoices[i + 1]?.menuItemId).reduce((sum, id) => sum + (id ? priceOf(id) : 0), 0);
  const depositPercent = options?.depositPercent ?? 0;
  const deposit = subtotal > 0 && depositPercent > 0 ? Math.round((subtotal * depositPercent) / 100) : 0;

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setSubmitting(true);
    setError(null);
    const sharedLines = shared.filter((line) => line.menuItemId).map(({ menuItemId, quantity }) => ({ menuItemId, quantity }));
    const seatLines = Array.from({ length: seatCount }, (_, i) => ({ seatNumber: i + 1, ...seatChoices[i + 1] }))
      .filter((seat) => seat.menuItemId)
      .map(({ seatNumber, name, menuItemId }) => ({ seatNumber, menuItemId, ...(name?.trim() ? { guestName: name.trim() } : {}) }));
    try {
      const res = await fetch(`${API_URL}/public/menu/${encodeURIComponent(slug)}/reservations`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerName: customerName.trim(),
          customerPhone: customerPhone.trim(),
          partySize,
          date,
          time,
          ...(branchId ? { branchId } : {}),
          ...(tableId ? { tableId } : {}),
          ...(notes.trim() ? { notes: notes.trim() } : {}),
          ...(sharedLines.length || seatLines.length ? { preOrder: { shared: sharedLines, seats: seatLines } } : {}),
        }),
      });
      if (!res.ok) throw new Error(await apiErrorMessage(res, 'No se pudo registrar la reserva'));
      setResult(await res.json());
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo registrar la reserva');
    } finally {
      setSubmitting(false);
    }
  };

  const header = (
    <header className="flex items-center gap-3">
      <Link href={`/menu/${slug}`} aria-label="Volver a la carta" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700">
        <ArrowLeft className="h-5 w-5" />
      </Link>
      {logoUrl ? (
        // eslint-disable-next-line @next/next/no-img-element -- logo del local (URL externa o /uploads)
        <img src={logoUrl} alt="" className="h-11 w-11 shrink-0 rounded-xl object-cover" />
      ) : (
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-600 text-lg font-black text-white">{restaurantName.charAt(0)}</span>
      )}
      <div className="min-w-0">
        <p className="truncate text-sm text-slate-500">{restaurantName}</p>
        <h1 className="text-xl font-black tracking-tight text-slate-900">Reserva tu mesa</h1>
      </div>
    </header>
  );

  const footer = <p className="pb-6 pt-2 text-center text-xs text-slate-400">Reservas en línea por KobePOS</p>;

  if (!reservationsEnabled) {
    return (
      <main className="min-h-screen bg-slate-50 px-4 py-6 text-slate-900">
        <div className="mx-auto max-w-xl space-y-6">
          {header}
          <p className="rounded-2xl border border-slate-200 bg-white p-5 text-sm text-slate-700">
            Por ahora {restaurantName} no está tomando reservas en línea. Puedes pedir desde la carta o escribirles por WhatsApp.
          </p>
          {footer}
        </div>
      </main>
    );
  }

  if (result) {
    return (
      <main className="min-h-screen bg-slate-50 px-4 py-6 text-slate-900">
        <div className="mx-auto max-w-xl space-y-5">
          {header}
          <section className="space-y-4 rounded-2xl border border-emerald-200 bg-white p-5 shadow-sm" aria-live="polite">
            <div className="flex items-center gap-3">
              <span className="flex h-12 w-12 items-center justify-center rounded-full bg-emerald-100 text-emerald-700">
                <Check className="h-6 w-6" />
              </span>
              <div>
                <h2 className="text-lg font-bold">{result.status === 'CONFIRMED' ? '¡Reserva confirmada!' : '¡Reserva recibida!'}</h2>
                <p className="text-sm text-slate-600">Te enviamos este resumen por WhatsApp.</p>
              </div>
            </div>
            <p className="whitespace-pre-wrap rounded-xl bg-[#d9fdd3] px-4 py-3 text-sm leading-relaxed text-slate-900">
              <WhatsAppText text={result.message} />
            </p>
            {result.depositAmount > 0 && (
              <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
                Para dejar lista la comida abona <strong>{money(result.depositAmount)}</strong> ({result.depositPercent} %) y envía el comprobante por WhatsApp.
              </p>
            )}
            <Link href={`/menu/${slug}`} className="inline-flex min-h-11 items-center rounded-xl border border-slate-300 px-4 text-sm font-semibold text-slate-700">
              Volver a la carta
            </Link>
          </section>
          {footer}
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-6 text-slate-900">
      <form onSubmit={submit} className="mx-auto max-w-xl space-y-5">
        {header}

        <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5" aria-label="Fecha, hora y mesa">
          {multiBranch && (
            <label className="block">
              <span className={labelClass}>Sede</span>
              <select value={branchId} onChange={(e) => setBranchId(e.target.value)} className={inputClass} required>
                <option value="">Elige la sede</option>
                {options!.branches.map((branch) => (
                  <option key={branch.id} value={branch.id}>
                    {branch.name}
                    {branch.address ? ` — ${branch.address}` : ''}
                  </option>
                ))}
              </select>
            </label>
          )}
          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className={labelClass}>Fecha</span>
              <input type="date" value={date} min={todayLocal()} onChange={(e) => setDate(e.target.value)} className={inputClass} required />
            </label>
            <label className="block">
              <span className={labelClass}>Hora</span>
              <input type="time" step={900} value={time} onChange={(e) => setTime(e.target.value)} className={inputClass} required />
            </label>
          </div>
          <div>
            <span className={labelClass} id="party-label">
              Personas
            </span>
            <div className="flex items-center gap-3" role="group" aria-labelledby="party-label">
              <button
                type="button"
                aria-label="Una persona menos"
                onClick={() => setPartySize((n) => Math.max(1, n - 1))}
                className="flex h-12 w-12 items-center justify-center rounded-xl border border-slate-300 bg-white text-slate-700"
              >
                <Minus className="h-5 w-5" />
              </button>
              <span className="min-w-16 text-center text-2xl font-black tabular-nums" aria-live="polite">
                {partySize}
              </span>
              <button
                type="button"
                aria-label="Una persona más"
                onClick={() => setPartySize((n) => Math.min(50, n + 1))}
                className="flex h-12 w-12 items-center justify-center rounded-xl border border-slate-300 bg-white text-slate-700"
              >
                <Plus className="h-5 w-5" />
              </button>
              <Users className="h-5 w-5 text-slate-400" aria-hidden />
            </div>
          </div>

          <div>
            <p className={labelClass}>Mesa</p>
            {!ready ? (
              <p className="text-sm text-slate-500">Elige fecha, hora y personas para ver las mesas libres.</p>
            ) : options?.past ? (
              <p className="text-sm text-rose-600">Esa hora ya pasó. Elige otra.</p>
            ) : loadingTables && !options?.tables.length ? (
              <p className="flex items-center gap-2 text-sm text-slate-500">
                <Loader2 className="h-4 w-4 animate-spin" /> Buscando mesas libres…
              </p>
            ) : (
              <div role="radiogroup" aria-label="Mesa" className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                <button
                  type="button"
                  role="radio"
                  aria-checked={tableId === ''}
                  onClick={() => setTableId('')}
                  className={`min-h-16 rounded-xl border px-3 py-2 text-left text-sm transition ${tableId === '' ? 'border-emerald-600 bg-emerald-50 text-emerald-900' : 'border-slate-200 bg-white text-slate-700'}`}
                >
                  <span className="block font-semibold">La que asigne el local</span>
                  <span className="block text-xs text-slate-500">La mejor para tu grupo</span>
                </button>
                {options?.tables.map((table) => (
                  <button
                    key={table.id}
                    type="button"
                    role="radio"
                    aria-checked={tableId === table.id}
                    onClick={() => setTableId(table.id)}
                    className={`min-h-16 rounded-xl border px-3 py-2 text-left text-sm transition ${tableId === table.id ? 'border-emerald-600 bg-emerald-50 text-emerald-900' : 'border-slate-200 bg-white text-slate-700'}`}
                  >
                    <span className="block font-semibold">Mesa {table.number}</span>
                    <span className="block text-xs text-slate-500">
                      {table.seats} {table.seats === 1 ? 'puesto' : 'puestos'}
                      {table.label ? ` · ${table.label}` : ''}
                    </span>
                  </button>
                ))}
              </div>
            )}
            {ready && options && !options.past && options.tables.length === 0 && !loadingTables && (
              <p className="mt-2 text-xs text-slate-500">No vemos mesas libres para esa hora; igual puedes enviar la solicitud y el local te confirma.</p>
            )}
          </div>
        </section>

        {products.length > 0 && (
          <section className="rounded-2xl border border-slate-200 bg-white shadow-sm">
            <button
              type="button"
              aria-expanded={preOrderOpen}
              aria-controls="preorder-panel"
              onClick={() => setPreOrderOpen((open) => !open)}
              className="flex min-h-14 w-full items-center justify-between gap-3 px-4 py-3 text-left sm:px-5"
            >
              <span>
                <span className="block font-bold">¿Quieren dejar listo lo que van a comer? (Opcional)</span>
                <span className="block text-xs text-slate-500">
                  Platos para compartir o uno por persona{depositPercent > 0 ? ` · adelanto del ${depositPercent} % si eligen comida` : ''}
                </span>
              </span>
              <ChevronDown className={`h-5 w-5 shrink-0 text-slate-500 transition ${preOrderOpen ? 'rotate-180' : ''}`} />
            </button>
            {preOrderOpen && (
              <div id="preorder-panel" className="space-y-5 border-t border-slate-200 px-4 py-4 sm:px-5">
                <div className="space-y-2">
                  <p className="text-sm font-semibold text-slate-700">🍽️ Plato compartido para la mesa</p>
                  {shared.map((line, index) => (
                    <div key={line.key} className="flex items-center gap-2">
                      <div className="min-w-0 flex-1">
                        <ProductSelect
                          products={products}
                          value={line.menuItemId}
                          label={`Plato para compartir ${index + 1}`}
                          emptyLabel="Elige un plato"
                          onChange={(id) => setShared((prev) => prev.map((l) => (l.key === line.key ? { ...l, menuItemId: id } : l)))}
                        />
                      </div>
                      <input
                        type="number"
                        min={1}
                        max={20}
                        aria-label={`Cantidad del plato para compartir ${index + 1}`}
                        value={line.quantity}
                        onChange={(e) =>
                          setShared((prev) =>
                            prev.map((l) => (l.key === line.key ? { ...l, quantity: Math.min(20, Math.max(1, Number(e.target.value) || 1)) } : l)),
                          )
                        }
                        className="h-12 w-16 rounded-xl border border-slate-300 bg-white text-center text-base text-slate-900"
                      />
                      <button
                        type="button"
                        aria-label={`Quitar el plato para compartir ${index + 1}`}
                        onClick={() => setShared((prev) => prev.filter((l) => l.key !== line.key))}
                        className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-slate-300 text-slate-500"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  ))}
                  <button
                    type="button"
                    onClick={() => setShared((prev) => [...prev, { key: Date.now() + prev.length, menuItemId: '', quantity: 1 }])}
                    className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-dashed border-slate-300 px-3 text-sm font-semibold text-slate-700"
                  >
                    <Plus className="h-4 w-4" /> Agregar plato para compartir
                  </button>
                </div>

                <div className="space-y-2">
                  <p className="text-sm font-semibold text-slate-700">
                    👤 Por persona{selectedTable ? ` · Mesa ${selectedTable.number}` : ''} ({seatCount} {seatCount === 1 ? 'puesto' : 'puestos'})
                  </p>
                  {Array.from({ length: seatCount }, (_, i) => i + 1).map((seat) => (
                    <div key={seat} className="grid grid-cols-[auto_1fr] items-center gap-2 sm:grid-cols-[auto_1fr_1.4fr]">
                      <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-slate-100 text-sm font-bold text-slate-600" aria-hidden>
                        {seat}
                      </span>
                      <input
                        aria-label={`Nombre de la persona del puesto ${seat}`}
                        placeholder={`Nombre de la persona ${seat}`}
                        maxLength={40}
                        value={seatChoices[seat]?.name ?? ''}
                        onChange={(e) => setSeatChoices((prev) => ({ ...prev, [seat]: { menuItemId: prev[seat]?.menuItemId ?? '', name: e.target.value } }))}
                        className={inputClass}
                      />
                      <div className="col-span-2 sm:col-span-1">
                        <ProductSelect
                          products={products}
                          value={seatChoices[seat]?.menuItemId ?? ''}
                          label={`Plato del puesto ${seat}`}
                          emptyLabel="Sin plato"
                          onChange={(id) => setSeatChoices((prev) => ({ ...prev, [seat]: { name: prev[seat]?.name ?? '', menuItemId: id } }))}
                        />
                      </div>
                    </div>
                  ))}
                </div>

                <div className="rounded-xl bg-slate-50 px-4 py-3 text-sm" aria-live="polite">
                  <p className="flex justify-between">
                    <span>Subtotal de la comida</span>
                    <strong>{money(subtotal)}</strong>
                  </p>
                  {deposit > 0 && (
                    <p className="mt-1 flex justify-between text-amber-800">
                      <span>Adelanto ({depositPercent} %)</span>
                      <strong>{money(deposit)}</strong>
                    </p>
                  )}
                  {subtotal > 0 && deposit === 0 && <p className="mt-1 text-slate-500">La comida se paga en el local.</p>}
                </div>
              </div>
            )}
          </section>
        )}

        <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5" aria-label="Tus datos">
          <label className="block">
            <span className={labelClass}>Nombre</span>
            <input value={customerName} onChange={(e) => setCustomerName(e.target.value)} autoComplete="name" maxLength={80} required className={inputClass} />
          </label>
          <label className="block">
            <span className={labelClass}>Celular de WhatsApp</span>
            <input
              value={customerPhone}
              onChange={(e) => setCustomerPhone(e.target.value)}
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              placeholder="300 123 4567"
              maxLength={30}
              required
              className={inputClass}
            />
            <span className="mt-1 block text-xs text-slate-500">Te enviamos la confirmación por WhatsApp.</span>
          </label>
          <label className="block">
            <span className={labelClass}>Notas (opcional)</span>
            <textarea value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={300} rows={2} placeholder="Cumpleaños, silla para bebé…" className={`${inputClass} h-auto py-3`} />
          </label>
        </section>

        {error && (
          <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
            {error}
          </p>
        )}

        <button
          type="submit"
          disabled={submitting || !ready || options?.past || customerName.trim().length < 2 || customerPhone.trim().length < 7}
          className="flex min-h-14 w-full items-center justify-center gap-2 rounded-2xl bg-emerald-600 px-5 text-base font-bold text-white shadow-lg shadow-emerald-600/20 transition hover:bg-emerald-500 disabled:opacity-50"
        >
          {submitting ? <Loader2 className="h-5 w-5 animate-spin" /> : <CalendarDays className="h-5 w-5" />}
          {deposit > 0 ? `Reservar · adelanto ${money(deposit)}` : 'Reservar mesa'}
        </button>
        {footer}
      </form>
    </main>
  );
}
