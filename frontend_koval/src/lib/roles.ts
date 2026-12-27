/**
 * RBAC en el frontend (solo UX: la autorización real la aplica el backend).
 * - SUPERADMIN: panel global /admin. Entra al dashboard de un restaurante solo en
 *   "Modo Dios" (operando un local elegido desde /admin).
 * - OWNER: dashboard completo de su restaurante.
 * - KITCHEN: perfil de cocina; lo que ve lo definen los permisos (ver lib/permissions.ts).
 */
export type UserRole = 'SUPERADMIN' | 'OWNER' | 'KITCHEN';

export const ROLE_LABELS: Record<UserRole, string> = {
  SUPERADMIN: 'SuperAdmin',
  OWNER: 'Dueño',
  KITCHEN: 'Cocina',
};

/** Zonas privadas de la app: solo aquí una sesión caducada lleva al login */
export const PROTECTED_PATH_PREFIXES = ['/dashboard', '/admin', '/kitchen'] as const;

/**
 * ¿La ruta es del panel (privada)? Se usa una lista de rutas privadas y no de públicas: la carta
 * también se abre por subdominio (pizzeria.kovalcloud.com/ se reescribe a /menu/<slug>, pero el
 * navegador sigue viendo "/"), así que cualquier ruta que no sea del panel se trata como pública.
 */
export function isProtectedAppPath(pathname: string): boolean {
  return PROTECTED_PATH_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
}
