'use client';

import React, { useEffect, useRef } from 'react';
import { Building2, ExternalLink, LogIn, Pencil, SlidersHorizontal } from 'lucide-react';
import { formatDateShort } from '@/lib/admin/format';
import type { AdminRestaurant } from '../types';
import CommercialProfileEditor from './CommercialProfileEditor';
import PlanTierSelect from './PlanTierSelect';

interface Props {
  restaurants: AdminRestaurant[];
  loading: boolean;
  token: string | null;
  /** Fila resaltada (recién creada o llegada con ?id=) */
  highlightId: string | null;
  onEditOwner: (restaurant: AdminRestaurant) => void;
  onModules: (restaurant: AdminRestaurant) => void;
  onGodMode: (restaurant: AdminRestaurant) => void;
  onPatch: (id: string, patch: Partial<AdminRestaurant>) => void;
  onError: (message: string) => void;
}

const actionClass =
  'inline-flex min-h-10 items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs whitespace-nowrap font-semibold transition-colors';

/** Tabla de gestión: plan, módulos, perfil comercial, dueño y Modo Dios por restaurante */
export default function RestaurantsTable({ restaurants, loading, token, highlightId, onEditOwner, onModules, onGodMode, onPatch, onError }: Props) {
  const scrolledTo = useRef<string | null>(null);

  // Al llegar con ?id=<id> (desde el Centro de Mando) se lleva esa fila a la vista, una sola vez
  useEffect(() => {
    if (!highlightId || scrolledTo.current === highlightId) return;
    const row = document.getElementById(`restaurant-${highlightId}`);
    if (!row) return;
    scrolledTo.current = highlightId;
    row.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [highlightId, restaurants]);

  return (
    <div className="overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-900">
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-zinc-800 bg-zinc-900/80 text-xs uppercase tracking-wider text-zinc-500">
            <tr>
              <th className="px-3 py-3 font-semibold">Restaurante</th>
              <th className="px-3 py-3 font-semibold">Dueño</th>
              <th className="px-3 py-3 font-semibold">Plan</th>
              <th className="px-3 py-3 text-center font-semibold" title="Pedidos aproximados por día y mesas declaradas (para cotizar)">
                Pedidos/día · Mesas
              </th>
              <th className="hidden px-3 py-3 font-semibold xl:table-cell whitespace-nowrap">Creación</th>
              <th className="px-3 py-3 text-right font-semibold">Acciones</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-800">
            {loading && restaurants.length === 0 ? (
              Array.from({ length: 3 }).map((_, i) => (
                <tr key={i}>
                  {Array.from({ length: 6 }).map((__, j) => (
                    <td key={j} className={`px-3 py-4 ${j === 4 ? 'hidden xl:table-cell' : ''}`}>
                      <div className="h-4 w-3/4 animate-pulse rounded bg-zinc-800" />
                    </td>
                  ))}
                </tr>
              ))
            ) : restaurants.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-3 py-14 text-center">
                  <Building2 className="mx-auto h-8 w-8 text-zinc-600" />
                  <p className="mt-2 text-sm text-zinc-400">Aún no hay restaurantes. Crea el primero.</p>
                </td>
              </tr>
            ) : (
              restaurants.map((r) => (
                <tr
                  key={r.id}
                  id={`restaurant-${r.id}`}
                  aria-current={highlightId === r.id ? 'true' : undefined}
                  className={`transition-colors hover:bg-zinc-800/40 ${highlightId === r.id ? 'bg-violet-500/10 ring-1 ring-inset ring-violet-500/40' : ''}`}
                >
                  <td className="px-3 py-4">
                    <p className="max-w-[200px] truncate font-semibold text-white" title={r.name}>{r.name}</p>
                    <a
                      href={`/menu/${r.slug}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex max-w-[200px] items-center gap-1 font-mono text-xs text-violet-300 hover:text-violet-200"
                      title="Ver menú público"
                    >
                      <span className="truncate">{r.subdomain || r.slug}</span>
                      <ExternalLink className="h-3 w-3 shrink-0" />
                    </a>
                  </td>
                  <td className="px-3 py-4">
                    {r.owner ? (
                      <>
                        <p className="max-w-[200px] truncate text-zinc-200" title={r.owner.email}>{r.owner.email}</p>
                        <p className="max-w-[200px] truncate text-xs text-zinc-500" title={r.owner.name}>{r.owner.name}</p>
                      </>
                    ) : (
                      <span className="text-xs text-amber-400">Sin dueño asignado</span>
                    )}
                  </td>
                  <td className="px-3 py-4">
                    <PlanTierSelect restaurant={r} token={token} onSaved={(patch) => onPatch(r.id, patch)} onError={onError} />
                  </td>
                  <td className="px-3 py-4">
                    <CommercialProfileEditor restaurant={r} token={token} onSaved={(patch) => onPatch(r.id, patch)} onError={onError} />
                  </td>
                  <td className="hidden whitespace-nowrap px-3 py-4 text-zinc-400 xl:table-cell">{formatDateShort(r.createdAt)}</td>
                  <td className="px-3 py-4">
                    <div className="flex items-center justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => onEditOwner(r)}
                        disabled={!r.owner}
                        className={`${actionClass} border-zinc-700 text-zinc-300 hover:border-violet-500/50 hover:text-white disabled:cursor-not-allowed disabled:opacity-40`}
                        title={r.owner ? `Editar el dueño de ${r.name}` : 'Este restaurante no tiene dueño asignado'}
                      >
                        <Pencil className="h-3.5 w-3.5" /> Dueño
                      </button>
                      <button type="button" onClick={() => onModules(r)} className={`${actionClass} border-zinc-700 text-zinc-300 hover:border-violet-500/50 hover:text-white`}>
                        <SlidersHorizontal className="h-3.5 w-3.5" /> Módulos
                      </button>
                      <button
                        type="button"
                        onClick={() => onGodMode(r)}
                        className={`${actionClass} border-orange-500/40 bg-orange-500/10 text-orange-300 hover:bg-orange-500/20 hover:text-orange-200`}
                        title={`Operar el dashboard de ${r.name}`}
                      >
                        <LogIn className="h-3.5 w-3.5" /> Modo Dios
                      </button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
