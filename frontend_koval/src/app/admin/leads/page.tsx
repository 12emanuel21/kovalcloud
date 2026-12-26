'use client';

import React from 'react';
import { Inbox, Loader2, RefreshCw, Search } from 'lucide-react';
import { dailyOrdersLabel } from '@/lib/landing';
import { formatDateTime, formatDay, formatTime } from '@/lib/admin/format';
import { LEAD_STATUSES, STATUS_LABELS, type LeadFilter } from '@/components/admin/leads/leads-constants';
import { useLeads } from '@/components/admin/leads/useLeads';
import { LeadIdentity, SourceBadge, StatusSelect, WhatsAppButton } from '@/components/admin/leads/LeadParts';
import NotesEditor from '@/components/admin/leads/NotesEditor';

/** SuperAdmin › Interesados: solicitudes de demo que llegan desde la landing (kobepos.com) */
export default function AdminLeadsPage() {
  const { data, error, loading, filter, setFilter, search, setSearch, query, savingId, patchLead, reload } = useLeads();
  const leads = data?.leads ?? [];
  const tabs: Array<{ id: LeadFilter; label: string; count: number | undefined }> = [
    { id: 'ALL', label: 'Todos', count: data?.total },
    ...LEAD_STATUSES.map((status) => ({ id: status as LeadFilter, label: STATUS_LABELS[status], count: data?.counts[status] })),
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-black tracking-tight text-white md:text-3xl">Interesados</h1>
          <p className="mt-1 text-sm text-zinc-400">Solicitudes de demostración que llegan desde la página kobepos.com</p>
        </div>
        <button
          type="button"
          onClick={reload}
          className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-zinc-700 px-3 text-sm text-zinc-300 transition hover:bg-zinc-800"
        >
          <RefreshCw className="h-4 w-4" /> Actualizar
        </button>
      </div>

      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div role="tablist" aria-label="Filtrar por estado" className="flex gap-1.5 overflow-x-auto pb-1">
          {tabs.map((tab) => {
            const active = filter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setFilter(tab.id)}
                className={`inline-flex min-h-10 shrink-0 items-center gap-2 rounded-xl border px-3 text-sm font-semibold transition ${
                  active ? 'border-violet-500 bg-violet-500/15 text-white' : 'border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-white'
                }`}
              >
                {tab.label}
                <span
                  className={`rounded-md px-1.5 text-xs ${
                    tab.id === 'NEW' && tab.count ? 'bg-emerald-500 text-white' : active ? 'bg-violet-500/30 text-violet-100' : 'bg-zinc-800 text-zinc-400'
                  }`}
                >
                  {tab.count ?? '–'}
                </span>
              </button>
            );
          })}
        </div>
        <label className="relative block lg:w-80">
          <span className="sr-only">Buscar interesados</span>
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" aria-hidden />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            maxLength={80}
            placeholder="Nombre, restaurante, ciudad o teléfono"
            className="min-h-11 w-full rounded-xl border border-zinc-700 bg-zinc-950 pl-9 pr-3 text-sm text-white placeholder:text-zinc-500 outline-none focus:border-violet-500"
          />
        </label>
      </div>

      {error && (
        <p role="alert" className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-sm text-rose-300">
          {error}
        </p>
      )}

      {loading && !data ? (
        <div className="flex items-center justify-center gap-2 rounded-2xl border border-zinc-800 bg-zinc-900 p-10 text-sm text-zinc-400">
          <Loader2 className="h-4 w-4 animate-spin" /> Cargando interesados…
        </div>
      ) : leads.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-zinc-700 bg-zinc-900/60 p-10 text-center">
          <Inbox className="mx-auto h-8 w-8 text-zinc-500" aria-hidden />
          <p className="mt-3 text-sm font-semibold text-zinc-300">
            {query || filter !== 'ALL' ? 'No hay interesados con este filtro' : 'Aún no llegan interesados'}
          </p>
          <p className="mt-1 text-xs text-zinc-500">Cuando alguien pida una demostración en la landing aparecerá aquí.</p>
        </div>
      ) : (
        <>
          {/* Escritorio: tabla */}
          <div className="hidden overflow-x-auto rounded-2xl border border-zinc-800 bg-zinc-900 xl:block">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-zinc-800 text-xs uppercase tracking-wide text-zinc-500">
                <tr>
                  <th className="px-3 py-3 font-semibold">Fecha</th>
                  <th className="px-3 py-3 font-semibold">Interesado</th>
                  <th className="px-3 py-3 font-semibold">Ciudad</th>
                  <th className="px-3 py-3 font-semibold">Pedidos/día</th>
                  <th className="px-3 py-3 font-semibold">Origen</th>
                  <th className="px-3 py-3 font-semibold">Estado y contacto</th>
                  <th className="px-3 py-3 font-semibold">Notas</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800">
                {leads.map((lead) => (
                  <tr key={lead.id} className="align-top">
                    <td className="whitespace-nowrap px-3 py-3 text-zinc-400">
                      <p className="text-zinc-300">{formatDay(lead.createdAt)}</p>
                      <p className="text-xs">{formatTime(lead.createdAt)}</p>
                    </td>
                    <td className="min-w-48 px-3 py-3">
                      <LeadIdentity lead={lead} />
                    </td>
                    <td className="px-3 py-3 text-zinc-300">{lead.city}</td>
                    <td className="whitespace-nowrap px-3 py-3 text-zinc-300">{dailyOrdersLabel(lead.dailyOrdersRange) ?? '—'}</td>
                    <td className="px-3 py-3">
                      <SourceBadge source={lead.source} />
                    </td>
                    <td className="px-3 py-3">
                      <div className="flex w-40 flex-col gap-2">
                        <StatusSelect lead={lead} disabled={savingId === lead.id} onChange={(status) => patchLead(lead, { status })} />
                        <WhatsAppButton lead={lead} />
                      </div>
                    </td>
                    <td className="w-60 px-3 py-3">
                      <NotesEditor key={`${lead.id}:${lead.notes ?? ''}`} lead={lead} saving={savingId === lead.id} onSave={(notes) => patchLead(lead, { notes })} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Móvil y tablet: tarjetas */}
          <ul className="space-y-3 xl:hidden">
            {leads.map((lead) => (
              <li key={lead.id} className="rounded-2xl border border-zinc-800 bg-zinc-900 p-4">
                <div className="flex items-start justify-between gap-3">
                  <LeadIdentity lead={lead} />
                  <span className="shrink-0 text-xs text-zinc-500">{formatDateTime(lead.createdAt)}</span>
                </div>
                <dl className="mt-3 grid grid-cols-2 gap-2 text-xs">
                  <div>
                    <dt className="text-zinc-500">Ciudad</dt>
                    <dd className="font-medium text-zinc-200">{lead.city}</dd>
                  </div>
                  <div>
                    <dt className="text-zinc-500">Pedidos/día</dt>
                    <dd className="font-medium text-zinc-200">{dailyOrdersLabel(lead.dailyOrdersRange) ?? '—'}</dd>
                  </div>
                  <div className="col-span-2 flex items-center gap-2">
                    <dt className="text-zinc-500">Origen</dt>
                    <dd>
                      <SourceBadge source={lead.source} />
                    </dd>
                  </div>
                </dl>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <StatusSelect lead={lead} disabled={savingId === lead.id} onChange={(status) => patchLead(lead, { status })} />
                  <WhatsAppButton lead={lead} />
                </div>
                <div className="mt-3">
                  <NotesEditor key={`${lead.id}:${lead.notes ?? ''}`} lead={lead} saving={savingId === lead.id} onSave={(notes) => patchLead(lead, { notes })} />
                </div>
              </li>
            ))}
          </ul>
          {data && data.leads.length >= 500 && <p className="text-center text-xs text-zinc-500">Se muestran los 500 más recientes. Usa la búsqueda para encontrar otros.</p>}
        </>
      )}
    </div>
  );
}
