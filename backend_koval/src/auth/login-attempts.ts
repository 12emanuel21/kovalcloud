/**
 * Intentos fallidos de inicio de sesión por CUENTA (correo), complemento del límite por IP
 * (LoginThrottlerGuard): frena la fuerza bruta repartida entre muchas IPs contra un mismo correo.
 *
 * - Cuenta contraseñas y códigos 2FA incorrectos, también de correos que no existen (así el bloqueo
 *   no revela qué correos están registrados).
 * - LOGIN_MAX_FAILURES fallos dentro de LOGIN_FAILURE_WINDOW_MS bloquean el correo LOGIN_LOCK_MS,
 *   incluso con la contraseña correcta. Un login exitoso limpia el contador.
 * - En memoria (una sola instancia del backend): un reinicio limpia los bloqueos.
 */
export const LOGIN_MAX_FAILURES = 10;
export const LOGIN_FAILURE_WINDOW_MS = 15 * 60_000;
export const LOGIN_LOCK_MS = 15 * 60_000;

/** Por encima de esta cantidad de correos guardados se descartan los vencidos (memoria acotada) */
const PRUNE_ABOVE = 5000;

interface Entry {
  failures: number;
  windowStart: number;
  lockedUntil: number;
}

export class LoginAttempts {
  private readonly entries = new Map<string, Entry>();

  constructor(
    private readonly now: () => number = Date.now,
    private readonly maxFailures = LOGIN_MAX_FAILURES,
    private readonly windowMs = LOGIN_FAILURE_WINDOW_MS,
    private readonly lockMs = LOGIN_LOCK_MS,
  ) {}

  /** Milisegundos que le quedan al bloqueo del correo (0 = puede intentar) */
  lockedFor(key: string): number {
    const entry = this.entries.get(key);
    if (!entry) return 0;
    return Math.max(0, entry.lockedUntil - this.now());
  }

  /** Registra un fallo; al llegar al máximo dentro de la ventana, bloquea el correo */
  recordFailure(key: string): void {
    const now = this.now();
    const entry = this.entries.get(key);
    if (!entry || now - entry.windowStart > this.windowMs) {
      this.entries.set(key, { failures: 1, windowStart: now, lockedUntil: 0 });
    } else {
      entry.failures += 1;
      if (entry.failures >= this.maxFailures) {
        entry.lockedUntil = now + this.lockMs;
        // Tras el bloqueo, la cuenta vuelve a empezar desde cero
        entry.failures = 0;
        entry.windowStart = now;
      }
    }
    if (this.entries.size > PRUNE_ABOVE) this.prune(now);
  }

  /** Login exitoso: olvida los fallos del correo */
  reset(key: string): void {
    this.entries.delete(key);
  }

  private prune(now: number): void {
    for (const [key, entry] of this.entries) {
      if (entry.lockedUntil <= now && now - entry.windowStart > this.windowMs) this.entries.delete(key);
    }
  }
}
