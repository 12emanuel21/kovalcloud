/**
 * Versión de WhatsApp Web con la que se conecta el socket.
 *
 * Baileys trae una versión fija (lib/Defaults/baileys-version.json) que se queda vieja: cuando WhatsApp
 * deja de aceptarla, TODA conexión se cierra con 405 "Connection Failure" — las sesiones vinculadas no
 * reconectan y las nuevas nunca reciben el QR (caída del 30-nov-2026). Por eso la versión se consulta
 * en vivo, se guarda unas horas y se vuelve a consultar en cuanto WhatsApp responde 405.
 *
 * Orden: WA_WEB_VERSION (override manual) → web.whatsapp.com → repositorio de Baileys → la fija.
 */

export type WAVersionTuple = [number, number, number];

export type VersionSource = 'env' | 'whatsapp-web' | 'baileys-repo' | 'bundled';

export interface ResolvedVersion {
  version: WAVersionTuple;
  source: VersionSource;
}

/** Cierre con el que WhatsApp rechaza una versión de cliente vieja */
export const VERSION_REJECTED_STATUS = 405;

/** Cada cuánto se vuelve a consultar la versión aunque no haya fallas */
export const VERSION_TTL_MS = 6 * 60 * 60 * 1000;

/** "2.3000.1057056278" o "2,3000,1057056278" → [2, 3000, 1057056278]; null si no es válida */
export function parseWaVersion(raw: string | undefined | null): WAVersionTuple | null {
  const parts = (raw ?? '').trim().split(/[.,]/).map((p) => p.trim());
  if (parts.length !== 3 || parts.some((p) => !/^\d+$/.test(p))) return null;
  const nums = parts.map(Number) as WAVersionTuple;
  return nums[0] > 0 ? nums : null;
}

/** ¿a es más nueva que b? */
export function isNewerVersion(a: WAVersionTuple, b: WAVersionTuple): boolean {
  for (let i = 0; i < 3; i++) {
    if (a[i] !== b[i]) return a[i] > b[i];
  }
  return false;
}

export const formatVersion = (v: WAVersionTuple) => v.join('.');

type Fetcher = () => Promise<{ version: number[]; isLatest?: boolean; error?: unknown }>;

export interface WaVersionDeps {
  bundled: WAVersionTuple;
  fetchWaWeb: Fetcher;
  fetchBaileysRepo: Fetcher;
  envVersion?: string;
  now?: () => number;
  ttlMs?: number;
  log?: (msg: string) => void;
}

const asTuple = (v: number[] | undefined): WAVersionTuple | null =>
  Array.isArray(v) && v.length === 3 && v.every((n) => Number.isInteger(n) && n >= 0) && v[0] > 0 ? (v as WAVersionTuple) : null;

/**
 * Resuelve y guarda la versión. Varias sesiones que reconectan a la vez comparten la misma consulta.
 * Nunca lanza: si no hay red, usa la última conocida o la fija.
 */
export class WaVersionResolver {
  private cached: (ResolvedVersion & { at: number }) | null = null;
  private stale = false;
  private inFlight: Promise<ResolvedVersion> | null = null;

  constructor(private readonly deps: WaVersionDeps) {}

  /** La versión para el próximo socket */
  async get(): Promise<ResolvedVersion> {
    const fromEnv = parseWaVersion(this.deps.envVersion);
    if (fromEnv) return { version: fromEnv, source: 'env' };

    const now = (this.deps.now ?? Date.now)();
    const ttl = this.deps.ttlMs ?? VERSION_TTL_MS;
    if (this.cached && !this.stale && now - this.cached.at < ttl) {
      return { version: this.cached.version, source: this.cached.source };
    }
    if (!this.inFlight) {
      this.inFlight = this.refresh(now).finally(() => {
        this.inFlight = null;
      });
    }
    return this.inFlight;
  }

  /** WhatsApp rechazó la versión (405): la próxima conexión vuelve a consultarla */
  markRejected(): void {
    this.stale = true;
  }

  private async refresh(now: number): Promise<ResolvedVersion> {
    const log = this.deps.log ?? (() => undefined);
    const candidates: ResolvedVersion[] = [];
    for (const [source, fetcher] of [
      ['whatsapp-web', this.deps.fetchWaWeb],
      ['baileys-repo', this.deps.fetchBaileysRepo],
    ] as const) {
      try {
        const res = await fetcher();
        const version = res.error ? null : asTuple(res.version);
        if (version) {
          candidates.push({ version, source });
          break; // la de WhatsApp Web es la de referencia; el repo solo si esa falla
        }
      } catch (err) {
        log(`No se pudo consultar la versión de WhatsApp (${source}): ${(err as Error)?.message || err}`);
      }
    }

    // Lo consultado (o lo último que funcionó); nunca una versión más vieja que la fija de Baileys
    let best: ResolvedVersion = candidates[0] ?? (this.cached ? { version: this.cached.version, source: this.cached.source } : { version: this.deps.bundled, source: 'bundled' });
    if (isNewerVersion(this.deps.bundled, best.version)) best = { version: this.deps.bundled, source: 'bundled' };

    const previous = this.cached?.version;
    if (candidates.length) {
      this.cached = { ...best, at: now };
      this.stale = false;
    }
    if (!previous || formatVersion(previous) !== formatVersion(best.version)) {
      log(`Versión de WhatsApp Web: ${formatVersion(best.version)} (${best.source})`);
    }
    return best;
  }
}
