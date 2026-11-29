import * as net from 'net';
import { internalApiHeaders } from '../config/secrets';

/** Ping en vivo de la infraestructura para el Radar (nunca lanza; cada uno con su tiempo máximo) */
export interface PingResult {
  ok: boolean;
  latencyMs: number | null;
  error?: string;
}

const withTimeout = <T>(promise: Promise<T>, ms: number, label: string) =>
  Promise.race([promise, new Promise<never>((_, reject) => setTimeout(() => reject(new Error(`${label}: sin respuesta en ${ms} ms`)), ms))]);

export async function pingDatabase(db: { $queryRaw: (...args: any[]) => Promise<unknown> }, timeoutMs = 2000): Promise<PingResult> {
  const started = Date.now();
  try {
    await withTimeout(db.$queryRaw`SELECT 1`, timeoutMs, 'Base de datos');
    return { ok: true, latencyMs: Date.now() - started };
  } catch (error: any) {
    return { ok: false, latencyMs: null, error: String(error?.message || error).slice(0, 200) };
  }
}

/**
 * PING a Redis por TCP (protocolo RESP, sin dependencias): "+PONG" = sano. Sin REDIS_URL: no configurado.
 * Soporta redis://[:clave@]host:puerto (y usuario:clave para ACL).
 */
export async function pingRedis(url = process.env.REDIS_URL, timeoutMs = 1500): Promise<PingResult & { configured: boolean }> {
  if (!url?.trim()) return { configured: false, ok: false, latencyMs: null, error: 'REDIS_URL no configurado' };
  let target: URL;
  try {
    target = new URL(url);
  } catch {
    return { configured: true, ok: false, latencyMs: null, error: 'REDIS_URL inválido' };
  }
  const started = Date.now();
  return new Promise((resolve) => {
    const socket = net.connect({ host: target.hostname, port: Number(target.port) || 6379 });
    let buffer = '';
    let done = false;
    const finish = (result: PingResult) => {
      if (done) return;
      done = true;
      socket.destroy();
      resolve({ configured: true, ...result });
    };
    socket.setTimeout(timeoutMs, () => finish({ ok: false, latencyMs: null, error: `sin respuesta en ${timeoutMs} ms` }));
    socket.on('error', (error) => finish({ ok: false, latencyMs: null, error: error.message.slice(0, 200) }));
    socket.on('connect', () => {
      const password = decodeURIComponent(target.password || '');
      const user = decodeURIComponent(target.username || '');
      if (password) socket.write(user ? `AUTH ${user} ${password}\r\n` : `AUTH ${password}\r\n`);
      socket.write('PING\r\n');
    });
    socket.on('data', (chunk) => {
      buffer += chunk.toString('utf8');
      if (buffer.includes('+PONG')) finish({ ok: true, latencyMs: Date.now() - started });
      else if (/^-|\r\n-/.test(buffer)) finish({ ok: false, latencyMs: null, error: buffer.split('\r\n').find((l) => l.startsWith('-'))?.slice(1, 200) });
    });
  });
}

/** Base del microservicio Baileys a partir de WHATSAPP_SERVICE_URL (".../send") */
export const baileysServiceBase = () => (process.env.WHATSAPP_SERVICE_URL || 'http://whatsapp_baileys:5000/send').replace(/\/send\/?$/, '');

/** Sesiones vivas de whatsapp_service (GET /status): restaurantId -> CONNECTED | QR_READY | DISCONNECTED... */
export async function fetchBaileysSessions(timeoutMs = 2500): Promise<PingResult & { sessions: Map<string, string> }> {
  const started = Date.now();
  try {
    const response = await withTimeout(fetch(`${baileysServiceBase()}/status`, { headers: internalApiHeaders() }), timeoutMs, 'WhatsApp (Baileys)');
    if (!response.ok) return { ok: false, latencyMs: null, error: `HTTP ${response.status}`, sessions: new Map() };
    const data = (await response.json()) as { sessions?: Array<{ restaurantId?: string; status?: string }> };
    const sessions = new Map<string, string>();
    for (const session of data.sessions ?? []) if (session.restaurantId && session.status) sessions.set(session.restaurantId, session.status);
    return { ok: true, latencyMs: Date.now() - started, sessions };
  } catch (error: any) {
    return { ok: false, latencyMs: null, error: String(error?.message || error).slice(0, 200), sessions: new Map() };
  }
}
