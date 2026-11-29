import { DisconnectReason } from '@whiskeysockets/baileys';

/**
 * Estado de la sesión que se reporta al backend (Radar de Catástrofes del SuperAdmin). Lógica pura:
 * qué cierre es una caída real, cuándo avisar del QR y cuándo de una conexión inestable.
 */
export type ReportedState = 'CONNECTED' | 'DISCONNECTED' | 'QR_REQUIRED' | 'RECONNECTING';

export interface SessionReport {
  state: ReportedState;
  code?: string;
  reason?: string;
  statusCode?: number;
}

/** Reintentos fallidos seguidos antes de avisar "conexión inestable" (los cortes de segundos no alertan) */
export const RECONNECTING_REPORT_AFTER = 3;

export const CONNECTED_REPORT: SessionReport = { state: 'CONNECTED' };
export const QR_REQUIRED_REPORT: SessionReport = { state: 'QR_REQUIRED', code: 'QR_REQUIRED', reason: 'Nuevo QR generado: falta escanearlo' };

/**
 * Qué reportar al cerrarse la conexión (null = nada todavía):
 * - 401 (logged out desde el teléfono): desconectada, hay que volver a escanear el QR.
 * - Sin vincular (QR caducado sin escanear): sigue requiriendo QR.
 * - 403 bloqueada / 440 abierta en otro lado / otros cierres sin reintento: desconectada.
 * - Cortes con reintento automático: solo tras RECONNECTING_REPORT_AFTER intentos seguidos.
 */
export function closeReport(
  statusCode: number | undefined,
  context: { isPaired: boolean; permanent: boolean; reconnectAttempts: number },
): SessionReport | null {
  if (statusCode === DisconnectReason.loggedOut) {
    return { state: 'DISCONNECTED', code: 'SESSION_DISCONNECTED', statusCode, reason: 'Sesión cerrada desde el teléfono (logged out): hay que escanear el QR de nuevo' };
  }
  if (!context.isPaired && statusCode !== DisconnectReason.restartRequired) {
    return { ...QR_REQUIRED_REPORT, ...(statusCode ? { statusCode } : {}), reason: 'El QR caducó sin escanearse' };
  }
  if (context.permanent) {
    if (statusCode === DisconnectReason.forbidden) {
      return { state: 'DISCONNECTED', code: 'SESSION_BLOCKED', statusCode, reason: 'WhatsApp bloqueó o restringió el número' };
    }
    if (statusCode === DisconnectReason.connectionReplaced) {
      return { state: 'DISCONNECTED', code: 'SESSION_REPLACED', statusCode, reason: 'La sesión se abrió en otro dispositivo' };
    }
    return { state: 'DISCONNECTED', code: 'SESSION_DISCONNECTED', ...(statusCode ? { statusCode } : {}), reason: 'Conexión cerrada sin reintento automático' };
  }
  if (context.reconnectAttempts >= RECONNECTING_REPORT_AFTER) {
    return {
      state: 'RECONNECTING',
      code: 'CONNECTION_UNSTABLE',
      ...(statusCode ? { statusCode } : {}),
      reason: `${context.reconnectAttempts} reintentos seguidos sin conectar`,
    };
  }
  return null;
}

/**
 * Evita reportar lo mismo una y otra vez (cada QR nuevo, cada reintento): solo cambios de estado/código.
 * Conectada siempre se reporta al pasar de otro estado (resuelve las alertas en el backend).
 */
export class SessionReportDeduper {
  private readonly last = new Map<string, string>();

  shouldReport(restaurantId: string, report: SessionReport): boolean {
    const key = `${report.state}|${report.code ?? ''}`;
    if (this.last.get(restaurantId) === key) return false;
    this.last.set(restaurantId, key);
    return true;
  }

  forget(restaurantId: string): void {
    this.last.delete(restaurantId);
  }
}
