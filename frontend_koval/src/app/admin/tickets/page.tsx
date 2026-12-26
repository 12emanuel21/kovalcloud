'use client';

import React, { useState } from 'react';
import { LifeBuoy, RefreshCw } from 'lucide-react';
import { useGodMode } from '@/lib/admin/useGodMode';
import { TICKET_STATUSES, TICKET_STATUS_STYLES, isTicketPending, type TicketStatus } from '@/lib/support-tickets';
import { useAdminTickets } from '@/components/admin/tickets/useAdminTickets';
import TicketRow, { ticketSelectClass } from '@/components/admin/tickets/TicketRow';

type StatusFilter = 'PENDING' | 'ALL' | TicketStatus;

/**
 * Soporte Global: tickets de todos los restaurantes (GET /admin/tickets, solo SUPERADMIN).
 * Los cambios reutilizan PATCH /restaurants/:id/tickets/:ticketId con el restaurante del ticket.
 */
export default function AdminTicketsPage() {
  const godMode = useGodMode();
  const { tickets, loading, error, updatingId, reload, updateTicket } = useAdminTickets();
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [filter, setFilter] = useState<StatusFilter>('PENDING');

  const pendingCount = tickets.filter(isTicketPending).length;
  const urgentCount = tickets.filter((t) => isTicketPending(t) && t.priority === 'URGENT').length;
  const visible = tickets.filter((t) => (filter === 'ALL' ? true : filter === 'PENDING' ? isTicketPending(t) : t.status === filter));

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-black tracking-tight text-white md:text-3xl">Soporte Global</h1>
          <p className="mt-1 text-sm text-zinc-400">
            {tickets.length} tickets en la plataforma · {pendingCount} pendientes
            {urgentCount > 0 && <span className="font-semibold text-rose-400"> · {urgentCount} urgentes</span>}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <select
            value={filter}
            onChange={(e) => setFilter(e.target.value as StatusFilter)}
            aria-label="Filtrar por estado"
            className={`${ticketSelectClass} min-h-11 text-sm`}
          >
            <option value="PENDING">Pendientes</option>
            <option value="ALL">Todos</option>
            {TICKET_STATUSES.map((s) => (
              <option key={s} value={s}>
                {TICKET_STATUS_STYLES[s].label}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={reload}
            disabled={loading}
            className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-zinc-700 px-3 text-sm text-zinc-300 transition hover:bg-zinc-800 disabled:opacity-50"
            aria-label="Recargar"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {error && (
        <div role="alert" className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-300">
          {error}
        </div>
      )}

      <div className="overflow-x-auto rounded-2xl border border-zinc-800 bg-zinc-900">
        <table className="w-full min-w-[720px] text-left text-sm">
          <thead className="border-b border-zinc-800 text-[11px] uppercase tracking-wider text-zinc-500">
            <tr>
              <th className="px-4 py-3 font-semibold">Restaurante</th>
              <th className="px-4 py-3 font-semibold">Asunto</th>
              <th className="px-4 py-3 font-semibold">Fecha</th>
              <th className="px-4 py-3 font-semibold">Prioridad</th>
              <th className="px-4 py-3 font-semibold">Estado</th>
              <th className="w-10 px-4 py-3" />
            </tr>
          </thead>
          <tbody>
            {loading && tickets.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-10 text-center text-xs text-zinc-500">
                  Cargando tickets...
                </td>
              </tr>
            ) : visible.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-14 text-center">
                  <LifeBuoy className="mx-auto mb-2 h-10 w-10 text-zinc-600" />
                  <p className="text-sm font-semibold text-zinc-300">{tickets.length === 0 ? 'Ningún restaurante ha abierto tickets' : 'No hay tickets con este filtro'}</p>
                </td>
              </tr>
            ) : (
              visible.map((ticket) => (
                <TicketRow
                  key={ticket.id}
                  ticket={ticket}
                  expanded={expandedId === ticket.id}
                  busy={updatingId === ticket.id}
                  onToggle={() => setExpandedId(expandedId === ticket.id ? null : ticket.id)}
                  onUpdate={(changes) => updateTicket(ticket, changes)}
                  onOpenAsOwner={() => godMode(ticket.restaurant, '/dashboard/support')}
                />
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
