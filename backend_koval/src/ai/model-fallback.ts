/**
 * Cadena de modelos de Gemini con salto inmediato al respaldo.
 *
 * En un pico de demanda Gemini responde 503 ("high demand") o 429; el SDK, por defecto, reintenta el
 * mismo modelo con espera exponencial y el cliente de WhatsApp quedaba minutos sin respuesta. Aquí
 * cada modelo se llama una sola vez (maxRetries: 0) con un tiempo máximo, y ante saturación o
 * timeout se pasa al siguiente modelo de la lista en el acto.
 */

export const DEFAULT_PRIMARY_MODEL = 'gemini-2.5-flash';
// gemini-2.5-flash-lite y gemini-2.0-flash ya no se ofrecen a cuentas nuevas (404): los respaldos quedaban muertos
export const DEFAULT_FALLBACK_MODELS = ['gemini-3.5-flash', 'gemini-3.5-flash-lite'];

/** Tiempo máximo por intento en la conversación (WhatsApp): el cliente no debe esperar más */
export const DEFAULT_AI_TIMEOUT_MS = 10_000;

/** Lista separada por comas -> nombres de modelo limpios (vacío o ausente -> []) */
const parseList = (value: string | undefined) =>
  (value ?? '')
    .split(',')
    .map((model) => model.trim())
    .filter(Boolean);

/**
 * Modelos en orden: GEMINI_MODEL (principal) y luego GEMINI_FALLBACK_MODEL (uno o varios separados
 * por coma). Sin variables: gemini-2.5-flash -> gemini-3.5-flash -> gemini-3.5-flash-lite.
 */
export function resolveModelChain(env: NodeJS.ProcessEnv = process.env): string[] {
  const primary = parseList(env.GEMINI_MODEL)[0] ?? DEFAULT_PRIMARY_MODEL;
  const fallbacks = parseList(env.GEMINI_FALLBACK_MODEL);
  return [...new Set([primary, ...(fallbacks.length ? fallbacks : DEFAULT_FALLBACK_MODELS)])];
}

/** GEMINI_TIMEOUT_MS (ms) o el valor por defecto */
export function resolveTimeoutMs(env: NodeJS.ProcessEnv = process.env, fallback = DEFAULT_AI_TIMEOUT_MS): number {
  const value = Number(env.GEMINI_TIMEOUT_MS);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

const OVERLOAD_STATUS = new Set([429, 500, 502, 503, 504]);
const OVERLOAD_TEXT = /high demand|overloaded|unavailable|resource[_ ]exhausted|rate limit|quota|try again later|timed? ?out|timeout|aborted/i;

/**
 * ¿El fallo es de capacidad del modelo (saturación, cuota o tiempo agotado)? Esos se resuelven con
 * otro modelo. Un JSON fuera del esquema, una llave inválida (401/403) o una petición mala (400) no.
 */
export function isOverloadError(error: unknown, depth = 0): boolean {
  if (!error || typeof error !== 'object' || depth > 3) return false;
  const e = error as {
    name?: string;
    message?: string;
    statusCode?: number;
    status?: number;
    lastError?: unknown;
    cause?: unknown;
  };
  if (e.name === 'TimeoutError' || e.name === 'AbortError') return true;
  const status = e.statusCode ?? e.status;
  if (typeof status === 'number') return OVERLOAD_STATUS.has(status);
  if (typeof e.message === 'string' && OVERLOAD_TEXT.test(e.message)) return true;
  // RetryError del SDK (lastError) o errores encadenados (cause)
  return isOverloadError(e.lastError, depth + 1) || isOverloadError(e.cause, depth + 1);
}

const RETIRED_TEXT = /no longer available|is not found|not found for api version|not supported for generatecontent/i;

/**
 * ¿El modelo ya no existe para esta cuenta (retirado o mal escrito)? Google responde 404 ("This model
 * ... is no longer available to new users"). Otro modelo sí lo resuelve.
 */
export function isRetiredModelError(error: unknown, depth = 0): boolean {
  if (!error || typeof error !== 'object' || depth > 3) return false;
  const e = error as { message?: string; statusCode?: number; status?: number; lastError?: unknown; cause?: unknown };
  const status = e.statusCode ?? e.status;
  if (status === 404) return true;
  if (typeof e.message === 'string' && RETIRED_TEXT.test(e.message)) return true;
  return isRetiredModelError(e.lastError, depth + 1) || isRetiredModelError(e.cause, depth + 1);
}

/** Modelos retirados detectados en este proceso: no se vuelven a intentar (cada intento suma latencia) */
const retiredModels = new Set<string>();
/** Solo para pruebas */
export function resetRetiredModels(): void {
  retiredModels.clear();
}

/** Error final cuando todos los modelos de la cadena estaban saturados */
export class AllModelsUnavailableError extends Error {
  constructor(
    readonly models: string[],
    readonly lastError: unknown,
  ) {
    super(`Ningún modelo de Gemini respondió a tiempo (${models.join(', ')})`);
    this.name = 'AllModelsUnavailableError';
  }
}

interface Logger {
  warn(message: string): void;
}

/**
 * Ejecuta `call` con cada modelo en orden hasta que uno responda. Cada intento lleva su propio
 * AbortSignal con el tiempo máximo. Un modelo retirado (404) se salta y no se vuelve a intentar en
 * este proceso. Otro error que no es de saturación se propaga de inmediato (otro modelo no lo
 * arreglaría); si todos están saturados o retirados, AllModelsUnavailableError.
 */
export async function runWithModelFallback<T>(
  models: string[],
  call: (model: string, abortSignal: AbortSignal) => Promise<T>,
  options: { timeoutMs: number; logger?: Logger; label?: string },
): Promise<T> {
  let lastError: unknown;
  // Sin retirar no queda ninguno: se intentan todos (quizá el 404 fue pasajero)
  const alive = models.filter((model) => !retiredModels.has(model));
  const chain = alive.length > 0 ? alive : models;
  for (const [index, model] of chain.entries()) {
    try {
      return await call(model, AbortSignal.timeout(options.timeoutMs));
    } catch (error) {
      const retired = isRetiredModelError(error);
      if (!retired && !isOverloadError(error)) throw error;
      if (retired) retiredModels.add(model);
      lastError = error;
      const next = chain[index + 1];
      const reason = error instanceof Error ? error.message : String(error);
      options.logger?.warn(
        `⚡ ${options.label ?? 'Gemini'}: ${model} ${retired ? 'retirado (no se volverá a usar)' : 'no disponible'} (${reason.slice(0, 120)})${next ? `; se usa ${next}` : ''}`,
      );
    }
  }
  throw new AllModelsUnavailableError(models, lastError);
}
