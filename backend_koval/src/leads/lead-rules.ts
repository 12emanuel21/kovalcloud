import { normalizeColombianPhone } from '../orders/phone';

/** Interesados de la landing comercial: valores permitidos y normalización (lógica pura) */
export const LEAD_STATUSES = ['NEW', 'CONTACTED', 'DEMO_SCHEDULED', 'WON', 'DISCARDED'] as const;
export type LeadStatus = (typeof LEAD_STATUSES)[number];

export const DAILY_ORDER_RANGES = ['<20', '20-50', '50-100', '100+'] as const;
export const PLAN_INTERESTS = ['PLUS', 'PRO'] as const;

export const DEFAULT_LEAD_SOURCE = 'landing';

/**
 * Origen del interesado (utm_source / ref de la publicidad): minúsculas, solo [a-z0-9._-], máx. 40.
 * "TikTok" -> "tiktok", "fb_ads" -> "fb_ads"; vacío o basura -> "landing".
 */
export function normalizeLeadSource(raw: unknown): string {
  if (typeof raw !== 'string') return DEFAULT_LEAD_SOURCE;
  const clean = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '')
    .slice(0, 40);
  return clean || DEFAULT_LEAD_SOURCE;
}

/** WhatsApp del interesado: solo dígitos, con 57 si es un celular colombiano de 10 dígitos */
export function normalizeLeadPhone(raw: string): string {
  return normalizeColombianPhone(raw.trim());
}

/** Texto libre de una línea: sin espacios repetidos ni saltos */
export const singleLine = (value: unknown) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : value);

/** Texto libre multilínea: recortado, con saltos normalizados */
export const multiLine = (value: unknown) =>
  typeof value === 'string' ? value.replace(/\r\n?/g, '\n').replace(/\n{3,}/g, '\n\n').trim() : value;
