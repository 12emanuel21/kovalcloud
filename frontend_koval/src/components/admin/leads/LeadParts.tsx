import React from 'react';
import { MessageCircle } from 'lucide-react';
import { leadGreeting, whatsappLink } from '@/lib/landing';
import { LEAD_STATUSES, STATUS_LABELS, STATUS_STYLES, type Lead, type LeadStatus } from './leads-constants';

export function LeadIdentity({ lead }: { lead: Lead }) {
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

export function SourceBadge({ source }: { source: string }) {
  return <span className="inline-block rounded-md border border-zinc-700 bg-zinc-800 px-1.5 py-0.5 font-mono text-[11px] text-zinc-300">{source}</span>;
}

export function StatusSelect({ lead, disabled, onChange }: { lead: Lead; disabled: boolean; onChange: (status: LeadStatus) => void }) {
  return (
    <select
      aria-label={`Estado de ${lead.restaurantName}`}
      value={lead.status}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value as LeadStatus)}
      className={`min-h-10 rounded-lg border px-2.5 text-xs font-semibold outline-none focus:ring-2 focus:ring-violet-500/40 disabled:opacity-50 ${STATUS_STYLES[lead.status]}`}
    >
      {LEAD_STATUSES.map((status) => (
        <option key={status} value={status} className="bg-white text-gray-900 dark:bg-slate-900 dark:text-white">
          {STATUS_LABELS[status]}
        </option>
      ))}
    </select>
  );
}

export function WhatsAppButton({ lead }: { lead: Lead }) {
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
