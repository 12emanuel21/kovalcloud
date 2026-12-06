/**
 * Landing comercial (kobepos.com): utilidades puras compartidas por la landing y la bandeja de
 * interesados del SuperAdmin.
 */

/** Dominio público para metadatos (Open Graph, canonical). Se fija al construir el frontend */
export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL || 'https://kobepos.com').replace(/\/+$/, '');

export const DAILY_ORDER_OPTIONS = [
  { value: '<20', label: 'Menos de 20' },
  { value: '20-50', label: '20 a 50' },
  { value: '50-100', label: '50 a 100' },
  { value: '100+', label: 'Más de 100' },
] as const;

export type PlanInterest = 'PLUS' | 'PRO';

export const dailyOrdersLabel = (value: string | null | undefined) =>
  DAILY_ORDER_OPTIONS.find((option) => option.value === value)?.label ?? null;

/** Origen del interesado desde la URL de la publicidad: ?utm_source=tiktok, ?ref=facebook o ?source= */
export function leadSourceFromSearch(search: string): string | undefined {
  const params = new URLSearchParams(search);
  const raw = params.get('utm_source') || params.get('ref') || params.get('source');
  const clean = raw?.trim().toLowerCase().replace(/[^a-z0-9._-]+/g, '').slice(0, 40);
  return clean || undefined;
}

/** Solo dígitos, con 57 si es un celular colombiano de 10 dígitos (para wa.me) */
export function whatsappDigits(phone: string | null | undefined): string | null {
  const digits = (phone ?? '').replace(/\D/g, '');
  if (!digits) return null;
  if (digits.length === 10 && digits.startsWith('3')) return `57${digits}`;
  return digits.length >= 7 ? digits : null;
}

export function whatsappLink(phone: string | null | undefined, text: string): string | null {
  const digits = whatsappDigits(phone);
  return digits ? `https://wa.me/${digits}?text=${encodeURIComponent(text)}` : null;
}

/** Primer nombre para un saludo cercano ("laura gómez" -> "Laura") */
export function firstName(name: string): string {
  const first = name.trim().split(/\s+/)[0] ?? '';
  return first ? first.charAt(0).toLocaleUpperCase('es-CO') + first.slice(1) : '';
}

/** Mensaje prellenado para el primer contacto con un interesado (bandeja del SuperAdmin) */
export function leadGreeting(lead: { name: string; restaurantName: string }): string {
  const who = firstName(lead.name);
  return (
    `¡Hola${who ? ` ${who}` : ''}! 👋 Te saluda el equipo de KobePOS. ` +
    `Gracias por pedir la demostración para *${lead.restaurantName}*. ` +
    `Nos encantaría mostrarte cómo recibir más pedidos por WhatsApp sin perder el control de tu caja. ` +
    `¿Qué día y hora te queda bien para una demo corta?`
  );
}

export type VideoEmbed = { kind: 'youtube' | 'vimeo'; src: string } | { kind: 'file'; src: string };

/**
 * Video de la sección "Cómo funciona" (NEXT_PUBLIC_LANDING_VIDEO_URL):
 *   YouTube (watch, youtu.be, shorts, embed) -> reproductor sin cookies
 *   Vimeo -> reproductor sin rastreo
 *   Archivo (/videos/demo.mp4 o https://.../demo.mp4|webm) -> <video>
 * Cualquier otra cosa: null (se muestra la vista previa de 3 pasos).
 */
export function videoEmbed(raw: string | null | undefined): VideoEmbed | null {
  const value = raw?.trim();
  if (!value) return null;
  if (/^\/[^/]/.test(value) && /\.(mp4|webm)(\?.*)?$/i.test(value)) return { kind: 'file', src: value };
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:') return null;
  const host = url.hostname.replace(/^www\.|^m\./, '');
  const id = (s: string | null | undefined) => (s && /^[\w-]{6,20}$/.test(s) ? s : null);
  if (host === 'youtube.com' || host === 'youtube-nocookie.com' || host === 'youtu.be') {
    const parts = url.pathname.split('/').filter(Boolean);
    const videoId =
      host === 'youtu.be' ? id(parts[0]) : url.pathname === '/watch' ? id(url.searchParams.get('v')) : ['embed', 'shorts', 'live'].includes(parts[0]) ? id(parts[1]) : null;
    return videoId ? { kind: 'youtube', src: `https://www.youtube-nocookie.com/embed/${videoId}?rel=0&modestbranding=1` } : null;
  }
  if (host === 'vimeo.com' || host === 'player.vimeo.com') {
    const videoId = url.pathname.split('/').filter(Boolean).find((part) => /^\d{5,12}$/.test(part));
    return videoId ? { kind: 'vimeo', src: `https://player.vimeo.com/video/${videoId}?dnt=1` } : null;
  }
  if (/\.(mp4|webm)$/i.test(url.pathname)) return { kind: 'file', src: url.toString() };
  return null;
}
