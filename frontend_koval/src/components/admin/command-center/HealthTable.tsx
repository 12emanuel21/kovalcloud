'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { Activity, Loader2, LogIn, Settings2, Store } from 'lucide-react';
import { ago, cop, usd } from '@/lib/admin/format';
import { PLAN_LABELS, resolvePlanTier } from '@/lib/admin/plan';
import { useGodMode } from '@/lib/admin/useGodMode';
import type { CommandCenterRow } from '../types';
import { WHATSAPP_BADGE } from './badges';

type Filter = 'all' | 'issues' | 'active';

/** Tabla de salud de la red (solo lectura): la gestión de plan, módulos y perfil vive en Restaurantes */
export default function HealthTable({ rows: all }: { rows: CommandCenterRow[] | undefined }) {
  const godMode = useGodMode();
  const [filter, setFilter] = useState<Filter>('all');
  const issuesCount = all?.filter((row) => row.hasIssues).length ?? 0;

  const rows = useMemo(() => {
    const list = all ?? [];
    if (filter === 'issues') return list.filter((row) => row.hasIssues);
    if (filter === 'active') return [...list].sort((a, b) => b.ordersToday - a.ordersToday || b.avgDailyOrders30 - a.avgDailyOrders30).slice(0, 15);
    return list;
  }, [all, filter]);

  const filters: Array<[Filter, string]> = [
    ['all', 'Todos'],
    ['issues', `Con fallas${issuesCount ? ` (${issuesCount})` : ''}`],
    ['active', 'Más activos'],
  ];

  return (
    <section aria-label="Tabla maestra de restaurantes" className="overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-900">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800 px-4 py-3">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
          <Store className="h-4 w-4 text-violet-300" /> Salud de los restaurantes
        </h2>
        <div role="tablist" aria-label="Filtro" className="flex gap-1 rounded-xl border border-zinc-800 bg-zinc-950 p-1">
          {filters.map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={filter === id}
              onClick={() => setFilter(id)}
              className={`min-h-10 rounded-lg px-3 text-xs font-semibold transition ${filter === id ? 'bg-violet-600 text-white' : 'text-zinc-400 hover:text-white'}`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[1100px] text-left text-sm">
          <thead className="border-b border-zinc-800 text-xs uppercase tracking-wider text-zinc-500">
            <tr>
              <th className="px-4 py-3 font-semibold">Restaurante</th>
              <th className="px-3 py-3 font-semibold">Plan</th>
              <th className="px-3 py-3 font-semibold">WhatsApp</th>
              <th className="px-3 py-3 text-right font-semibold">Pedidos hoy</th>
              <th className="px-3 py-3 text-center font-semibold">Prom. real/día · Estimado</th>
              <th className="px-3 py-3 text-right font-semibold">Mesas</th>
              <th className="px-3 py-3 text-right font-semibold">IA del mes</th>
              <th className="px-4 py-3 text-right font-semibold">Acciones</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-800">
            {!all ? (
              <tr>
                <td colSpan={8} className="px-4 py-10 text-center text-zinc-500">
                  <Loader2 className="mx-auto h-5 w-5 animate-spin" />
                </td>
              </tr>
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={8} className="px-4 py-10 text-center text-sm text-zinc-500">
                  {filter === 'issues' ? '¡Ningún local con fallas! 🎉' : 'Aún no hay restaurantes.'}
                </td>
              </tr>
            ) : (
              rows.map((row) => <HealthRow key={row.id} row={row} onGodMode={godMode} />)
            )}
          </tbody>
        </table>
      </div>
      <p className="flex items-center gap-1.5 border-t border-zinc-800 px-4 py-2 text-[11px] text-zinc-500">
        <Activity className="h-3 w-3" /> Promedio real de los últimos 30 días vs. pedidos/día declarados. Se actualiza solo cada 30 s.
      </p>
    </section>
  );
}

function HealthRow({ row, onGodMode }: { row: CommandCenterRow; onGodMode: (row: CommandCenterRow) => void }) {
  const badge = WHATSAPP_BADGE[row.whatsapp.state];
  return (
    <tr className={row.hasIssues ? 'bg-rose-500/5' : ''}>
      <td className="px-4 py-3">
        <p className="font-semibold text-white">{row.name}</p>
        <p className="font-mono text-xs text-zinc-500">
          {row.slug}
          {row.suspended && <span className="ml-2 font-sans font-bold text-amber-300">Suspendido</span>}
        </p>
      </td>
      <td className="px-3 py-3">
        <span className="inline-block rounded-md border border-violet-500/40 bg-violet-500/10 px-2 py-0.5 text-xs font-semibold text-violet-200">
          {PLAN_LABELS[resolvePlanTier(row.planTier)]}
        </span>
      </td>
      <td className="px-3 py-3">
        <p className={`text-sm font-semibold ${badge.className}`} title={row.whatsapp.message ?? undefined}>
          {badge.label}
        </p>
        <p className="text-xs text-zinc-500">
          {row.whatsapp.channel === 'META' ? 'Meta Cloud API' : 'Baileys'}
          {row.whatsapp.minutesDown !== null ? ` · ${ago(row.whatsapp.minutesDown)}` : ''}
        </p>
      </td>
      <td className="px-3 py-3 text-right text-base font-bold tabular-nums text-white">{row.ordersToday}</td>
      <td className="px-3 py-3 text-center tabular-nums text-zinc-200">
        <span title="Promedio real de pedidos/día (últimos 30 días)">{row.avgDailyOrders30}</span>
        <span className="mx-2 text-zinc-600">·</span>
        <span title="Pedidos/día declarados por el local">{row.estimatedDailyOrders ?? '—'}</span>
      </td>
      <td className="px-3 py-3 text-right tabular-nums text-zinc-300">{row.declaredTableCount ?? '—'}</td>
      <td className="px-3 py-3 text-right">
        <p className="tabular-nums text-zinc-200">{cop(row.aiCostMonthCop)}</p>
        <p className="text-xs text-zinc-500">{usd(row.aiCostMonthUsd)}</p>
      </td>
      <td className="px-4 py-3">
        <div className="flex justify-end gap-2">
          <Link
            href={`/admin/restaurants?id=${encodeURIComponent(row.id)}`}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-zinc-700 px-3 text-xs font-semibold text-zinc-200 hover:border-violet-500/50 hover:text-white"
          >
            <Settings2 className="h-3.5 w-3.5" /> Gestionar
          </Link>
          <button
            type="button"
            onClick={() => onGodMode(row)}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-orange-500/40 bg-orange-500/10 px-3 text-xs font-semibold text-orange-300 hover:bg-orange-500/20"
          >
            <LogIn className="h-3.5 w-3.5" /> Modo Dios
          </button>
        </div>
      </td>
    </tr>
  );
}
