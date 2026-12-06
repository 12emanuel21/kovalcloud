/**
 * Orígenes permitidos para CORS (API REST y Socket.IO).
 *
 * En producción todo entra por nginx en el mismo dominio (/api, /socket.io), así que el navegador casi
 * nunca hace peticiones cruzadas: esta lista evita que otra web use la API desde el navegador de un
 * usuario. Se permiten:
 *   - FRONTEND_URL (el dominio principal configurado en .env)
 *   - kobepos.com y www.kobepos.com (dominio comercial)
 *   - kovalcloude.autobotsdev.dev (dominio anterior, temporal para no romper accesos viejos)
 *   - CORS_ORIGINS: lista extra separada por comas (opcional)
 *   - subdominios de un nivel de esos dominios por https (carta de un restaurante: pizzeria.kobepos.com)
 * Fuera de producción se permite cualquier origen (panel en :3030 hablando directo con :4000, IP de la LAN...).
 * Sin cabecera Origin (servidor a servidor, webhooks, curl) no aplica CORS y se deja pasar.
 */
export const COMMERCIAL_ORIGINS = ['https://kobepos.com', 'https://www.kobepos.com'];
export const LEGACY_ORIGINS = ['https://kovalcloude.autobotsdev.dev'];

type Env = Record<string, string | undefined>;

/** "https://KobePOS.com/" -> "https://kobepos.com"; null si no es una URL http(s) */
export function normalizeOrigin(raw: string | undefined | null): string | null {
  if (!raw) return null;
  try {
    const url = new URL(raw.trim());
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    return url.origin.toLowerCase();
  } catch {
    return null;
  }
}

export function allowedOrigins(env: Env = process.env): string[] {
  const extra = (env.CORS_ORIGINS || '').split(',');
  const all = [env.FRONTEND_URL, ...extra, ...COMMERCIAL_ORIGINS, ...LEGACY_ORIGINS].map(normalizeOrigin);
  return [...new Set(all.filter((o): o is string => Boolean(o)))];
}

/** ¿El host es un subdominio de un solo nivel de root? ("pizza.kobepos.com" de "kobepos.com") */
function isSingleLevelSubdomain(host: string, root: string): boolean {
  if (!host.endsWith(`.${root}`)) return false;
  const label = host.slice(0, -(root.length + 1));
  return /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label);
}

export function isAllowedOrigin(origin: string | undefined | null, env: Env = process.env): boolean {
  if (!origin) return true;
  if (env.NODE_ENV !== 'production') return true;
  const normalized = normalizeOrigin(origin);
  if (!normalized) return false;
  const allowed = allowedOrigins(env);
  if (allowed.includes(normalized)) return true;

  const url = new URL(normalized);
  if (url.protocol !== 'https:') return false;
  return allowed.some((entry) => {
    const base = new URL(entry);
    if (base.protocol !== 'https:' || base.port !== url.port) return false;
    const root = base.hostname.replace(/^www\./, '');
    return isSingleLevelSubdomain(url.hostname, root);
  });
}

/** Callback para `cors` (Nest enableCors y Socket.IO): sin cabeceras CORS para orígenes no permitidos */
export function corsOrigin(origin: string | undefined, callback: (err: Error | null, allow?: boolean) => void): void {
  callback(null, isAllowedOrigin(origin));
}
