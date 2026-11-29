'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { CalendarDays, Check, Loader2, RefreshCw, Utensils, Wallet, X } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { usePlanFeatures } from '@/lib/plan-features';
import { PlanLocked } from '@/components/plan/PlanLocked';
import { formatCustomerPhone } from '@/lib/customer-phone';
import { RESTAURANT_TIMEZONE } from '@/lib/business-hours';

const API_URL = '/api';
const POLL_MS = 20_000;

interface Reservation {
  id: string;
  customerName: string;
  customerPhone: string;
  partySize: number;
  reservedAt: string;
  status: 'PENDING' | 'CONFIRMED' | 'REJECTED' | 'CANCELLED';
  notes: string | null;
  rejectionReason: string | null;
  table: { id: string; number: string; seats: number } | null;
  branch: { id: string; name: string } | null;
  channel?: string;
  /** Pre-pedido: sin seatNumber = para compartir */
  preOrderItems?: PreOrderItem[] | null;
  preOrderSubtotal?: number;
  depositAmount?: number;
  depositStatus?: 'NOT_REQUIRED' | 'PENDING' | 'PAID';
}

interface PreOrderItem {
  seatNumber?: number;
  guestName?: string;
  name: string;
  quantity: number;
  unitPrice: number;
  notes?: string;
}

const money = (value: number) => `$${Math.round(value).toLocaleString('es-CO')}`;

/** Platos para compartir primero y luego cada puesto ("Puesto 1 · Juan") */
function groupPreOrder(items: PreOrderItem[]): Array<{ label: string; items: PreOrderItem[] }> {
  const groups: Array<{ label: string; items: PreOrderItem[] }> = [];
  const shared = items.filter((item) => item.seatNumber === undefined || item.seatNumber === null);
  if (shared.length) groups.push({ label: 'Para compartir', items: shared });
  const seats = [...new Set(items.map((item) => item.seatNumber).filter((n): n is number => typeof n === 'number'))].sort((a, b) => a - b);
  for (const seat of seats) {
    const seatItems = items.filter((item) => item.seatNumber === seat);
    const guest = seatItems.find((item) => item.guestName)?.guestName;
    groups.push({ label: `Puesto ${seat}${guest ? ` · ${guest}` : ''}`, items: seatItems });
  }
  return groups;
}

function PreOrderBlock({ reservation }: { reservation: Reservation }) {
  const items = Array.isArray(reservation.preOrderItems) ? reservation.preOrderItems : [];
  if (items.length === 0) return null;
  return (
    <div className="mt-2 rounded-lg border border-slate-800 bg-slate-900/60 p-3" aria-label={`Comida pre-ordenada de ${reservation.customerName}`}>
      <p className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-slate-200">
        <Utensils className="h-3.5 w-3.5 text-amber-300" /> Comida pre-ordenada
      </p>
      <div className="grid gap-2 sm:grid-cols-2">
        {groupPreOrder(items).map((group) => (
          <div key={group.label}>
            <p className="text-[11px] font-bold uppercase tracking-wide text-slate-400">{group.label}</p>
            <ul className="text-xs text-slate-300">
              {group.items.map((item, i) => (
                <li key={i}>
                  {item.quantity}x {item.name} · {money(item.unitPrice * item.quantity)}
                  {item.notes ? <span className="text-slate-500"> ({item.notes})</span> : null}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <p className="mt-2 text-xs text-slate-300">
        Subtotal <strong>{money(reservation.preOrderSubtotal ?? 0)}</strong>
        {reservation.depositStatus && reservation.depositStatus !== 'NOT_REQUIRED' && (
          <>
            {' · '}Adelanto <strong>{money(reservation.depositAmount ?? 0)}</strong>{' '}
            <span
              className={`rounded-full border px-1.5 py-0.5 text-[10px] font-bold ${
                reservation.depositStatus === 'PAID' ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300' : 'border-amber-500/30 bg-amber-500/10 text-amber-300'
              }`}
            >
              {reservation.depositStatus === 'PAID' ? 'Adelanto pagado' : 'Adelanto pendiente'}
            </span>
          </>
        )}
      </p>
    </div>
  );
}

const STATUS: Record<Reservation['status'], { label: string; className: string }> = {
  PENDING: { label: 'Por confirmar', className: 'border-amber-500/30 bg-amber-500/10 text-amber-300' },
  CONFIRMED: { label: 'Confirmada', className: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300' },
  REJECTED: { label: 'Rechazada', className: 'border-rose-500/30 bg-rose-500/10 text-rose-300' },
  CANCELLED: { label: 'Cancelada', className: 'border-slate-600 bg-slate-800 text-slate-300' },
};

const when = (iso: string) =>
  new Date(iso).toLocaleString('es-CO', { timeZone: RESTAURANT_TIMEZONE, weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

async function apiErrorMessage(res: Response, fallback: string): Promise<string> {
  const data = await res.json().catch(() => ({}));
  const message = Array.isArray(data.message) ? data.message.join('. ') : data.message;
  return message || fallback;
}

/** Reservas de mesa: las por confirmar con Confirmar / Rechazar (avisa al cliente por WhatsApp) y las próximas */
export default function ReservationsPage() {
  const { has, ready } = usePlanFeatures();
  if (!ready) return <div className="h-40 animate-pulse rounded-xl border border-slate-800 bg-slate-950" aria-label="Cargando" />;
  if (!has('reservations')) return <PlanLocked feature="reservations" />;
  return <ReservationsBoard />;
}

function ReservationsBoard() {
  const { token, restaurantId } = useAuth();
  const [reservations, setReservations] = useState<Reservation[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const base = restaurantId ? `${API_URL}/restaurants/${encodeURIComponent(restaurantId)}/reservations` : null;

  const load = useCallback(async () => {
    if (!base || !token) return null;
    const res = await fetch(base, { cache: 'no-store', headers: { Authorization: `Bearer ${token}` } });
    if (!res.ok) throw new Error(await apiErrorMessage(res, 'No se pudieron cargar las reservas'));
    return (await res.json()) as Reservation[];
  }, [base, token]);

  useEffect(() => {
    let cancelled = false;
    const run = () =>
      load()
        .then((data) => {
          if (!cancelled && data) {
            setReservations(data);
            setError(null);
          }
        })
        .catch((err: unknown) => {
          if (!cancelled) setError(err instanceof Error ? err.message : 'No se pudieron cargar las reservas');
        });
    run();
    const interval = setInterval(run, POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [load]);

  const markDepositPaid = async (reservation: Reservation) => {
    if (!base) return;
    setBusyId(reservation.id);
    setError(null);
    try {
      const res = await fetch(`${base}/${reservation.id}/deposit-paid`, { method: 'PATCH', headers: { Authorization: `Bearer ${token}` } });
      if (!res.ok) throw new Error(await apiErrorMessage(res, 'No se pudo marcar el adelanto'));
      const updated: Reservation = await res.json();
      setReservations((prev) => (prev ?? []).map((r) => (r.id === updated.id ? { ...r, ...updated } : r)));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo marcar el adelanto');
    } finally {
      setBusyId(null);
    }
  };

  const decide = async (reservation: Reservation, action: 'confirm' | 'reject') => {
    if (!base) return;
    let body: Record<string, unknown> = {};
    if (action === 'reject') {
      const reason = window.prompt('Motivo para el cliente (opcional):', '');
      if (reason === null) return;
      body = reason.trim() ? { reason: reason.trim() } : {};
    }
    setBusyId(reservation.id);
    setError(null);
    try {
      const res = await fetch(`${base}/${reservation.id}/${action}`, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!res.ok) throw new Error(await apiErrorMessage(res, 'No se pudo actualizar la reserva'));
      const updated: Reservation = await res.json();
      setReservations((prev) => (prev ?? []).map((r) => (r.id === updated.id ? { ...r, ...updated } : r)));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo actualizar la reserva');
    } finally {
      setBusyId(null);
    }
  };

  const pending = (reservations ?? []).filter((r) => r.status === 'PENDING');
  const others = (reservations ?? []).filter((r) => r.status !== 'PENDING');

  const card = (r: Reservation) => (
    <li key={r.id} className="flex flex-col gap-3 rounded-xl border border-slate-800 bg-slate-950 p-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-sm font-bold text-white">{r.customerName}</p>
          <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${STATUS[r.status].className}`}>{STATUS[r.status].label}</span>
        </div>
        <p className="mt-1 text-sm text-slate-300">
          <CalendarDays className="mr-1 inline h-3.5 w-3.5 text-slate-500" />
          {when(r.reservedAt)} · {r.partySize} {r.partySize === 1 ? 'persona' : 'personas'}
          {r.table ? ` · Mesa ${r.table.number} (${r.table.seats} sillas)` : ' · sin mesa asignada'}
          {r.branch ? ` · ${r.branch.name}` : ''}
        </p>
        <p className="text-xs text-slate-500">{formatCustomerPhone(r.customerPhone)}</p>
        {r.notes && <p className="mt-1 text-xs text-amber-200/80">{r.notes}</p>}
        {r.rejectionReason && <p className="mt-1 text-xs text-rose-300/80">Motivo: {r.rejectionReason}</p>}
        <PreOrderBlock reservation={r} />
      </div>
      {(r.status === 'PENDING' || r.depositStatus === 'PENDING') && (
        <div className="flex shrink-0 flex-wrap gap-2">
          {r.depositStatus === 'PENDING' && r.status !== 'REJECTED' && r.status !== 'CANCELLED' && (
            <button
              type="button"
              onClick={() => markDepositPaid(r)}
              disabled={busyId === r.id}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-amber-500/40 px-4 text-sm font-bold text-amber-300 transition hover:bg-amber-500/10 disabled:opacity-50"
            >
              <Wallet className="h-4 w-4" />
              Marcar adelanto pagado
            </button>
          )}
          {r.status === 'PENDING' && (
          <>
          <button
            type="button"
            onClick={() => decide(r, 'confirm')}
            disabled={busyId === r.id}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-emerald-600 px-4 text-sm font-bold text-white transition hover:bg-emerald-500 disabled:opacity-50"
          >
            {busyId === r.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
            Confirmar
          </button>
          <button
            type="button"
            onClick={() => decide(r, 'reject')}
            disabled={busyId === r.id}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-rose-500/40 px-4 text-sm font-bold text-rose-300 transition hover:bg-rose-500/10 disabled:opacity-50"
          >
            <X className="h-4 w-4" />
            Rechazar
          </button>
          </>
          )}
        </div>
      )}
    </li>
  );

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-slate-400">Al confirmar o rechazar, el cliente recibe el aviso por WhatsApp.</p>
        <button
          type="button"
          onClick={() => load().then((data) => data && setReservations(data)).catch(() => undefined)}
          className="flex min-h-11 items-center gap-2 rounded-lg border border-slate-800 px-3 text-xs font-medium text-slate-300 hover:text-white"
        >
          <RefreshCw className="h-3.5 w-3.5" /> Actualizar
        </button>
      </div>
      {error && <p role="alert" className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-300">{error}</p>}

      <section aria-label="Por confirmar" className="space-y-3">
        <h2 className="text-sm font-semibold text-white">
          Por confirmar <span className="font-mono text-amber-300">{pending.length}</span>
        </h2>
        {reservations === null ? (
          <div className="h-20 animate-pulse rounded-xl border border-slate-800 bg-slate-950" />
        ) : pending.length === 0 ? (
          <p className="rounded-xl border border-slate-800 bg-slate-950 px-4 py-6 text-center text-sm text-slate-500">No hay reservas por confirmar.</p>
        ) : (
          <ul className="space-y-2">{pending.map(card)}</ul>
        )}
      </section>

      <section aria-label="Próximas" className="space-y-3">
        <h2 className="text-sm font-semibold text-white">Próximas y recientes</h2>
        {others.length === 0 ? (
          <p className="text-sm text-slate-500">
            Sin reservas próximas. Activa las reservas por WhatsApp en{' '}
            <Link href="/dashboard/settings?tab=mesas" className="text-emerald-400 hover:underline">
              Ajustes › Mesas y reservas
            </Link>
            .
          </p>
        ) : (
          <ul className="space-y-2">{others.map(card)}</ul>
        )}
      </section>
    </div>
  );
}
