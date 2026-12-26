import type { WhatsAppState } from '../types';

export const WHATSAPP_BADGE: Record<WhatsAppState, { label: string; className: string }> = {
  CONNECTED: { label: '🟢 Conectado', className: 'text-emerald-300' },
  WARNING: { label: '🟡 Inestable', className: 'text-amber-300' },
  QR_REQUIRED: { label: '🟡 Falta escanear QR', className: 'text-amber-300' },
  DISCONNECTED: { label: '🔴 Desconectado', className: 'text-rose-300' },
  ERROR: { label: '🔴 Error de Meta', className: 'text-rose-300' },
  UNKNOWN: { label: '⚪ Sin datos', className: 'text-zinc-400' },
  NOT_LINKED: { label: '⚪ Sin vincular', className: 'text-zinc-500' },
};

export const TONE = {
  ok: 'border-emerald-500/30 bg-emerald-500/10',
  warn: 'border-amber-500/40 bg-amber-500/10',
  bad: 'border-rose-500/50 bg-rose-500/15',
} as const;

export type Tone = keyof typeof TONE;
