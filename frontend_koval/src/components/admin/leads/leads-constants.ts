export const LEAD_STATUSES = ['NEW', 'CONTACTED', 'DEMO_SCHEDULED', 'WON', 'DISCARDED'] as const;
export type LeadStatus = (typeof LEAD_STATUSES)[number];

export const STATUS_LABELS: Record<LeadStatus, string> = {
  NEW: 'Nuevo',
  CONTACTED: 'Contactado',
  DEMO_SCHEDULED: 'Demo agendada',
  WON: 'Cliente',
  DISCARDED: 'Descartado',
};

export const STATUS_STYLES: Record<LeadStatus, string> = {
  NEW: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200',
  CONTACTED: 'border-sky-500/40 bg-sky-500/15 text-sky-200',
  DEMO_SCHEDULED: 'border-violet-500/40 bg-violet-500/15 text-violet-200',
  WON: 'border-amber-500/40 bg-amber-500/15 text-amber-200',
  DISCARDED: 'border-zinc-600 bg-zinc-800 text-zinc-400',
};

export interface Lead {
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

/** GET /superadmin/leads */
export interface LeadsResponse {
  leads: Lead[];
  counts: Record<LeadStatus, number>;
  total: number;
}

export type LeadFilter = 'ALL' | LeadStatus;
