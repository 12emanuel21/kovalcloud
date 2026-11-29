/**
 * Radar de Catástrofes: qué fallas de servicios externos se registran y cómo se clasifican.
 * Funciones puras (las usan el cliente de Gemini, el de Meta y el canal interno de Baileys).
 */
export const HEALTH_SERVICES = ['GEMINI', 'BAILEYS', 'META_WHATSAPP', 'DATABASE'] as const;
export type HealthService = (typeof HEALTH_SERVICES)[number];
export const HEALTH_SEVERITIES = ['WARNING', 'CRITICAL'] as const;
export type HealthSeverity = (typeof HEALTH_SEVERITIES)[number];

export interface HealthIssue {
  service: HealthService;
  severity: HealthSeverity;
  code: string;
  message: string;
  restaurantId?: string | null;
}

const MAX_MESSAGE = 500;
const clip = (text: string) => text.replace(/\s+/g, ' ').trim().slice(0, MAX_MESSAGE);

/** Texto y código HTTP de un error del AI SDK (APICallError, RetryError con lastError, causa anidada) */
function errorParts(error: unknown): { status: number | null; text: string } {
  const seen = new Set<unknown>();
  let status: number | null = null;
  const texts: string[] = [];
  const visit = (value: any, depth: number) => {
    if (!value || typeof value !== 'object' || seen.has(value) || depth > 4) return;
    seen.add(value);
    const code = Number(value.statusCode ?? value.status ?? value.response?.status);
    if (status === null && Number.isInteger(code) && code >= 400 && code < 600) status = code;
    for (const key of ['message', 'responseBody', 'code', 'reason']) if (typeof value[key] === 'string') texts.push(value[key]);
    visit(value.lastError, depth + 1);
    visit(value.cause, depth + 1);
    visit(value.data?.error, depth + 1);
    if (Array.isArray(value.errors)) value.errors.slice(-2).forEach((inner: unknown) => visit(inner, depth + 1));
  };
  visit(error, 0);
  if (texts.length === 0 && typeof error === 'string') texts.push(error);
  return { status, text: texts.join(' | ') };
}

/**
 * Falla de Gemini que requiere acción (cuota, saldo o clave). Timeouts y errores puntuales del modelo
 * no se registran (los cubre el modelo de respaldo). null = no es una catástrofe.
 */
export function classifyGeminiError(error: unknown, modelId: string): HealthIssue | null {
  const { status, text } = errorParts(error);
  const detail = clip(`[${modelId}] ${text || `HTTP ${status}`}`);
  if (status === 429 || /RESOURCE_EXHAUSTED|quota/i.test(text)) {
    return { service: 'GEMINI', severity: 'CRITICAL', code: '429_QUOTA', message: detail };
  }
  if (status === 402 || /billing|prepay|credits? (?:are )?(?:depleted|exhausted)|payment required/i.test(text)) {
    return { service: 'GEMINI', severity: 'CRITICAL', code: '402_BILLING', message: detail };
  }
  if (status === 403 || /API_KEY_INVALID|API key not valid|PERMISSION_DENIED|API key expired/i.test(text)) {
    return { service: 'GEMINI', severity: 'CRITICAL', code: '403_INVALID_KEY', message: detail };
  }
  return null;
}

/** Prefijo con el que se guarda el modelo en el mensaje (para resolver solo los de ese modelo) */
export const geminiModelPrefix = (modelId: string) => `[${modelId}]`;

/**
 * Error de la API de Meta (WhatsApp Cloud) que pone en riesgo la línea del restaurante.
 * https://developers.facebook.com/docs/whatsapp/cloud-api/support/error-codes
 * Errores de un solo destinatario (fuera de la ventana de 24 h, número inválido) no se registran.
 */
export function classifyMetaError(error: { code?: number; error_subcode?: number; message?: string; error_data?: { details?: string } } | null | undefined): Omit<
  HealthIssue,
  'restaurantId'
> | null {
  const code = Number(error?.code);
  if (!Number.isFinite(code)) return null;
  const message = clip(`Meta ${code}: ${error?.error_data?.details || error?.message || 'error'}`);
  if (code === 190) return { service: 'META_WHATSAPP', severity: 'CRITICAL', code: 'TOKEN_EXPIRED', message };
  if (code === 10 || code === 200 || (code === 100 && /permission|token/i.test(message))) {
    return { service: 'META_WHATSAPP', severity: 'CRITICAL', code: 'TOKEN_INVALID', message };
  }
  if (code === 131042) return { service: 'META_WHATSAPP', severity: 'CRITICAL', code: '402_BILLING', message };
  if (code === 131031 || code === 368 || code === 131045) return { service: 'META_WHATSAPP', severity: 'CRITICAL', code: 'ACCOUNT_RESTRICTED', message };
  if (code === 130429 || code === 131048 || code === 131056 || code === 80007 || code === 4) {
    return { service: 'META_WHATSAPP', severity: 'WARNING', code: 'RATE_LIMIT', message };
  }
  return null;
}

/** Estado que reporta whatsapp_service (Baileys) por POST /internal/whatsapp/status */
export const BAILEYS_STATES = ['CONNECTED', 'DISCONNECTED', 'QR_REQUIRED', 'RECONNECTING'] as const;
export type BaileysState = (typeof BAILEYS_STATES)[number];

/** Reporte de Baileys -> evento a registrar (null = conectada: se resuelven los abiertos) */
export function baileysIssue(report: { state: BaileysState; code?: string | null; reason?: string | null; statusCode?: number | null }): Omit<
  HealthIssue,
  'restaurantId'
> | null {
  const detail = (text: string) => clip(`${text}${report.statusCode ? ` (código ${report.statusCode})` : ''}${report.reason ? `: ${report.reason}` : ''}`);
  switch (report.state) {
    case 'CONNECTED':
      return null;
    case 'QR_REQUIRED':
      return { service: 'BAILEYS', severity: 'WARNING', code: 'QR_REQUIRED', message: detail('La sesión de WhatsApp espera que escaneen el QR') };
    case 'RECONNECTING':
      return { service: 'BAILEYS', severity: 'WARNING', code: report.code || 'CONNECTION_UNSTABLE', message: detail('WhatsApp se desconectó y está reintentando') };
    case 'DISCONNECTED':
    default:
      return { service: 'BAILEYS', severity: 'CRITICAL', code: report.code || 'SESSION_DISCONNECTED', message: detail('La sesión de WhatsApp se desconectó') };
  }
}
