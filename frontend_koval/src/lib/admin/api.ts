/** Base de las llamadas del panel SuperAdmin (nginx quita el prefijo /api al llegar al backend) */
export const API_URL = '/api';

/** Cabecera de autenticación; con json=true agrega Content-Type para cuerpos JSON */
export function authHeaders(token: string | null, json = false): Record<string, string> {
  return json ? { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' } : { Authorization: `Bearer ${token}` };
}

/** Mensaje de error del backend (string o lista de validaciones) o el texto de respaldo */
export async function apiErrorMessage(res: Response, fallback: string): Promise<string> {
  const data = await res.json().catch(() => ({}));
  const message = Array.isArray(data.message) ? data.message.join('. ') : data.message;
  return message || fallback;
}
