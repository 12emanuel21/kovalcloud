import React from 'react';
import { ChevronDown, LogIn } from 'lucide-react';
import {
  TICKET_PRIORITIES,
  TICKET_PRIORITY_STYLES,
  TICKET_STATUSES,
  TICKET_STATUS_STYLES,
  formatTicketDate,
  type AdminSupportTicket,
  type SupportTicket,
  type TicketPriority,
  type TicketStatus,
} from '@/lib/support-tickets';
import { TicketPriorityBadge, TicketStatusBadge } from '@/components/support/TicketBadges';

export const ticketSelectClass =
  'rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-xs text-white outline-none focus:border-violet-500 disabled:opacity-50';

interface Props {
  ticket: AdminSupportTicket;
  expanded: boolean;
  busy: boolean;
  onToggle: () => void;
  onUpdate: (changes: Partial<Pick<SupportTicket, 'status' | 'priority'>>) => void;
  onOpenAsOwner: () => void;
}

/** Fila del ticket + detalle expandible (descripción, estado, prioridad y Modo Dios al soporte del local) */
export default function TicketRow({ ticket, expanded, busy, onToggle, onUpdate, onOpenAsOwner }: Props) {
  return (
    <>
      <tr
        onClick={onToggle}
        aria-expanded={expanded}
        className={`cursor-pointer border-b border-zinc-800/60 transition ${expanded ? 'bg-zinc-800/50' : 'hover:bg-zinc-800/30'}`}
      >
        <td className="px-4 py-3">
          <p className="font-semibold text-white">{ticket.restaurant.name}</p>
          <p className="text-[11px] text-zinc-500">/{ticket.restaurant.slug}</p>
        </td>
        <td className={`max-w-xs truncate px-4 py-3 ${ticket.status === 'CLOSED' ? 'text-zinc-500 line-through' : 'text-zinc-200'}`}>{ticket.subject}</td>
        <td className="whitespace-nowrap px-4 py-3 text-xs text-zinc-400">{formatTicketDate(ticket.createdAt)}</td>
        <td className="px-4 py-3">
          <TicketPriorityBadge priority={ticket.priority} />
        </td>
        <td className="px-4 py-3">
          <TicketStatusBadge status={ticket.status} />
        </td>
        <td className="px-4 py-3">
          <ChevronDown className={`h-4 w-4 text-zinc-500 transition-transform ${expanded ? 'rotate-180' : ''}`} />
        </td>
      </tr>
      {expanded && (
        <tr className="border-b border-zinc-800/60 bg-zinc-950/50">
          <td colSpan={6} className="space-y-4 px-4 pb-5 pt-3">
            <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-zinc-300">{ticket.description}</p>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
              <div className="flex flex-wrap items-end gap-3">
                <label className="space-y-1">
                  <span className="block text-[10px] font-bold uppercase tracking-widest text-zinc-500">Estado</span>
                  <select
                    value={ticket.status}
                    disabled={busy}
                    onChange={(e) => onUpdate({ status: e.target.value as TicketStatus })}
                    className={`${ticketSelectClass} min-h-10 w-40`}
                  >
                    {TICKET_STATUSES.map((s) => (
                      <option key={s} value={s}>
                        {TICKET_STATUS_STYLES[s].label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="block text-[10px] font-bold uppercase tracking-widest text-zinc-500">Prioridad</span>
                  <select
                    value={ticket.priority}
                    disabled={busy}
                    onChange={(e) => onUpdate({ priority: e.target.value as TicketPriority })}
                    className={`${ticketSelectClass} min-h-10 w-36`}
                  >
                    {TICKET_PRIORITIES.map((p) => (
                      <option key={p} value={p}>
                        {TICKET_PRIORITY_STYLES[p].label}
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  type="button"
                  onClick={onOpenAsOwner}
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-orange-500/30 bg-orange-500/10 px-3 text-xs font-semibold text-orange-300 transition hover:bg-orange-500/20"
                >
                  <LogIn className="h-3.5 w-3.5" />
                  Entrar como Dueño
                </button>
              </div>
              <p className="text-[10px] text-zinc-500">{busy ? 'Guardando...' : `Actualizado: ${formatTicketDate(ticket.updatedAt)}`}</p>
            </div>
          </td>
        </tr>
      )}
    </>
  );
}
