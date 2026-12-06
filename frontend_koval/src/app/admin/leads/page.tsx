'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Check, Inbox, Loader2, MessageCircle, RefreshCw, Search } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { dailyOrdersLabel, leadGreeting, whatsappLink } from '@/lib/landing';

const API_URL = '/api';

const LEAD_STATUSES = ['NEW', 'CONTACTED', 'DEMO_SCHEDULED', 'WON', 'DISCARDED'] as const;
type LeadStatus = (typeof LEAD_STATUSES)[number];

const STATUS_LABELS: Record<LeadStatus, string> = {
  NEW: 'Nuevo',
  CONTACTED: 'Contactado',
  DEMO_SCHEDULED: 'Demo agendada',
  WON: 'Cliente',
  DISCARDED: 'Descartado',
};

const STATUS_STYLES: Record<LeadStatus, string> = {
  NEW: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200',
  CONTACTED: 'border-sky-500/40 bg-sky-500/15 text-sky-200',
  DEMO_SCHEDULED: 'border-violet-500/40 bg-violet-500/15 text-violet-200',
  WON: 'border-amber-500/40 bg-amber-500/15 text-amber-200',
  DISCARDED: 'border-zinc-600 bg-zinc-800 text-zinc-400',
};

interface Lead {
  id: string;
  name: string;
  restaurantName: string;
  city: string;
  phone: string;
  dailyOrdersRange: string | null;
  planInterest: 'PLUS' | 'PRO' | null;
  message: string | null;
  source: string;
  status: LeadStatus;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

interface LeadsResponse {
  leads: Lead[];
  counts: Record<LeadStatus, number>;
  total: number;
}

type Filter = 'ALL' | LeadStatus;

async function apiErrorMessage(res: Response, fallback: string): Promise<string> {
  const data = await res.json().catch(() => ({}));
  const message = Array.isArray(data.message) ? data.message.join('. ') : data.message;
  return message || fallback;
}

const formatDate = (iso: string) =>
  new Date(iso).toLocaleString('es-CO', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const formatDay = (iso: string) => new Date(iso).toLocaleDateString('es-CO', { day: 'numeric', month: 'short' });
const formatTime = (iso: string) => new Date(iso).toLocaleTimeString('es-CO', { hour: 'numeric', minute: '2-digit' });

const selectClass =
  'min-h-10 rounded-lg border px-2.5 text-xs font-semibold outline-none focus:ring-2 focus:ring-violet-500/40 disabled:opacity-50 [color-scheme:dark]';

/** SuperAdmin › Interesados: solicitudes de demo que llegan desde la landing (kobepos.com) */
export default function AdminLeadsPage() {
  const { token } = useAuth();
  const [data, setData] = useState<LeadsResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<Filter>('ALL');
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [savingId, setSavingId] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  // La búsqueda se aplica al dejar de escribir
  useEffect(() => {
    const timer = setTimeout(() => setQuery(search.trim()), 350);
    return () => clearTimeout(timer);
  }, [search]);

  const fetchLeads = useCallback(async (): Promise<LeadsResponse> => {
    const params = new URLSearchParams();
    if (filter !== 'ALL') params.set('status', filter);
    if (query) params.set('q', query);
    const res = await fetch(`${API_URL}/superadmin/leads${params.size ? `?${params}` : ''}`, {
      cache: 'no-store',
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) throw new Error(await apiErrorMessage(res, 'No se pudieron cargar los interesados'));
    return res.json();
  }, [token, filter, query]);

  // setState solo en los callbacks de la promesa
  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    fetchLeads()
      .then((next) => {
        if (cancelled) return;
        setData(next);
        setError(null);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'No se pudieron cargar los interesados');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [token, fetchLeads, reloadKey]);

  const patchLead = async (lead: Lead, patch: { status?: LeadStatus; notes?: string }) => {
    setSavingId(lead.id);
    setError(null);
    try {
      const res = await fetch(`${API_URL}/superadmin/leads/${lead.id}`, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      if (!res.ok) throw new Error(await apiErrorMessage(res, 'No se pudo guardar el cambio'));
      const saved = (await res.json()) as Lead;
      setData((prev) => {
        if (!prev) return prev;
        const counts = { ...prev.counts };
        if (saved.status !== lead.status) {
          counts[lead.status] = Math.max(0, counts[lead.status] - 1);
          counts[saved.status] += 1;
        }
        // Si hay filtro de estado y el interesado ya no aplica, sale de la lista
        const leads =
          filter !== 'ALL' && saved.status !== filter
            ? prev.leads.filter((l) => l.id !== saved.id)
            : prev.leads.map((l) => (l.id === saved.id ? saved : l));
        return { ...prev, leads, counts };
      });
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar el cambio');
      return false;
    } finally {
      setSavingId(null);
    }
  };

  const leads = data?.leads ?? [];
  const tabs: Array<{ id: Filter; label: string; count: number | undefined }> = [
    { id: 'ALL', label: 'Todos', count: data?.total },
    ...LEAD_STATUSES.map((status) => ({ id: status as Filter, label: STATUS_LABELS[status], count: data?.counts[status] })),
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
          onClick={() => setReloadKey((k) => k + 1)}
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
                  <span className="shrink-0 text-xs text-zinc-500">{formatDate(lead.createdAt)}</span>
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

function LeadIdentity({ lead }: { lead: Lead }) {
  return (
    <div className="min-w-0">
      <p className="font-semibold text-white">{lead.restaurantName}</p>
      <p className="text-xs text-zinc-400">
        {lead.name} · <span className="font-mono">{lead.phone}</span>
      </p>
      {lead.planInterest && (
        <span className="mt-1 inline-block rounded-md border border-violet-500/40 bg-violet-500/10 px-1.5 py-0.5 text-[11px] font-semibold text-violet-200">
          Interés: Plan {lead.planInterest === 'PRO' ? 'Pro' : 'Plus'}
        </span>
      )}
      {lead.message && (
        <p className="mt-1.5 max-w-sm whitespace-pre-line text-xs italic text-zinc-400" title={lead.message}>
          “{lead.message.length > 220 ? `${lead.message.slice(0, 220)}…` : lead.message}”
        </p>
      )}
    </div>
  );
}

function SourceBadge({ source }: { source: string }) {
  return <span className="inline-block rounded-md border border-zinc-700 bg-zinc-800 px-1.5 py-0.5 font-mono text-[11px] text-zinc-300">{source}</span>;
}

function StatusSelect({ lead, disabled, onChange }: { lead: Lead; disabled: boolean; onChange: (status: LeadStatus) => void }) {
  return (
    <select
      aria-label={`Estado de ${lead.restaurantName}`}
      value={lead.status}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value as LeadStatus)}
      className={`${selectClass} ${STATUS_STYLES[lead.status]}`}
    >
      {LEAD_STATUSES.map((status) => (
        <option key={status} value={status} className="bg-zinc-900 text-white">
          {STATUS_LABELS[status]}
        </option>
      ))}
    </select>
  );
}

function NotesEditor({ lead, saving, onSave }: { lead: Lead; saving: boolean; onSave: (notes: string) => Promise<boolean> }) {
  const [draft, setDraft] = useState(lead.notes ?? '');
  const dirty = draft.trim() !== (lead.notes ?? '').trim();
  return (
    <div className="flex items-start gap-1.5">
      <textarea
        aria-label={`Notas de ${lead.restaurantName}`}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        maxLength={2000}
        rows={2}
        placeholder="Notas internas…"
        className="min-h-10 w-full resize-y rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-xs text-white placeholder:text-zinc-600 outline-none focus:border-violet-500"
      />
      {dirty && (
        <button
          type="button"
          onClick={() => onSave(draft)}
          disabled={saving}
          aria-label="Guardar notas"
          title="Guardar notas"
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-violet-600 text-white transition hover:bg-violet-500 disabled:opacity-50"
        >
          {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
        </button>
      )}
    </div>
  );
}

function WhatsAppButton({ lead }: { lead: Lead }) {
  const href = whatsappLink(lead.phone, leadGreeting(lead));
  if (!href) return <span className="text-xs text-zinc-500">Número inválido</span>;
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex min-h-10 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-[#25D366] px-3 text-xs font-bold text-white shadow-sm transition hover:brightness-105"
    >
      <MessageCircle className="h-4 w-4" aria-hidden /> Abrir WhatsApp
    </a>
  );
}
