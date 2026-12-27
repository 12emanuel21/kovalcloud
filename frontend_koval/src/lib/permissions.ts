/**
 * Permisos del perfil de rol en el frontend (solo UX: la autorización real la aplica el backend).
 * Única fuente de verdad de permisos, rutas del dashboard y pantalla de inicio por usuario.
 */

/** Debe coincidir con backend_koval/src/permissions/permissions.catalog.ts */
export const PERMISSION_KEYS = [
  'dashboard.view',
  'reports.view',
  'orders.view',
  'orders.manage',
  'orders.cancel',
  'pos.use',
  'kds.view',
  'menu.view',
  'menu.edit',
  'inventory.manage',
  'chats.view',
  'chats.reply',
  'whatsapp.manage',
  'qr.manage',
  'reservations.manage',
  'settings.edit',
  'team.manage',
  'support.use',
] as const;
export type PermissionKey = (typeof PERMISSION_KEYS)[number];

/** Subconjunto del usuario de sesión que necesitan estas funciones (evita importar AuthContext) */
export interface PermissionUser {
  role?: string;
  /** Efectivos (perfil ∩ módulos del plan). Ausente en sesiones antiguas hasta refrescar el perfil */
  permissions?: string[];
  roleProfile?: { id: string; slug: string; name: string; homePath: string } | null;
  restaurant?: { id: string } | null;
}

/** Pantalla para quien no tiene ninguna ruta permitida (fuera de las zonas protegidas: sin bucles) */
export const NO_ACCESS_PATH = '/sin-acceso';

/** Ruta del dashboard (prefijo) -> permiso requerido. Gana el prefijo más largo */
export const ROUTE_PERMISSIONS: Readonly<Record<string, PermissionKey>> = {
  '/dashboard': 'dashboard.view',
  '/dashboard/orders': 'orders.view',
  '/dashboard/menu': 'menu.view',
  '/dashboard/chats': 'chats.view',
  '/dashboard/reservations': 'reservations.manage',
  '/dashboard/qr': 'qr.manage',
  '/dashboard/whatsapp': 'whatsapp.manage',
  '/dashboard/settings': 'settings.edit',
  '/dashboard/support': 'support.use',
  '/kitchen': 'kds.view',
};

/** Orden de preferencia al elegir la primera pantalla permitida ('/kitchen' se completa con el restaurante) */
const LANDING_ORDER = [
  '/dashboard',
  '/dashboard/orders',
  '/dashboard/menu',
  '/dashboard/chats',
  '/dashboard/reservations',
  '/dashboard/qr',
  '/kitchen',
  '/dashboard/whatsapp',
  '/dashboard/settings',
  '/dashboard/support',
];

const isSuperAdmin = (user?: PermissionUser | null) => user?.role === 'SUPERADMIN';

/** ¿Ya sabemos los permisos? (sesiones antiguas no los traen hasta refrescar el perfil) */
export function permissionsLoaded(user?: PermissionUser | null): boolean {
  return Boolean(user) && (isSuperAdmin(user) || Array.isArray(user?.permissions));
}

export function hasPermission(user: PermissionUser | null | undefined, key: PermissionKey): boolean {
  if (!user) return false;
  if (isSuperAdmin(user)) return true;
  return user.permissions?.includes(key) ?? false;
}

export function hasAll(user: PermissionUser | null | undefined, keys: readonly PermissionKey[]): boolean {
  return keys.every((key) => hasPermission(user, key));
}

/** Permiso que protege una ruta (prefijo más largo); undefined si la ruta no es del mapa */
export function permissionForPath(pathname: string): PermissionKey | undefined {
  let best: string | undefined;
  for (const prefix of Object.keys(ROUTE_PERMISSIONS)) {
    const matches = pathname === prefix || pathname.startsWith(`${prefix}/`);
    if (matches && (!best || prefix.length > best.length)) best = prefix;
  }
  return best ? ROUTE_PERMISSIONS[best] : undefined;
}

/** ¿Puede el usuario abrir esta ruta del dashboard o del KDS? (SUPERADMIN al dashboard solo en Modo Dios) */
export function canAccessPath(user: PermissionUser | null | undefined, pathname: string, isImpersonating = false): boolean {
  if (!user) return false;
  if (isSuperAdmin(user)) return pathname.startsWith('/dashboard') ? isImpersonating : true;
  const required = permissionForPath(pathname);
  return required ? hasPermission(user, required) : false;
}

function resolveRealPath(user: PermissionUser, path: string): string | null {
  if (path !== '/kitchen') return path;
  return user.restaurant?.id ? `/kitchen/${user.restaurant.id}` : null;
}

/** Primera pantalla que el usuario puede abrir, o null si ninguna */
export function firstAllowedPath(user: PermissionUser | null | undefined): string | null {
  if (!user || isSuperAdmin(user)) return null;
  for (const path of LANDING_ORDER) {
    const real = resolveRealPath(user, path);
    if (real && canAccessPath(user, real)) return real;
  }
  return null;
}

/**
 * A dónde va el usuario tras iniciar sesión o al entrar a una zona que no le corresponde.
 * SUPERADMIN -> /admin; homePath del perfil si existe y está permitido; si no, la primera
 * pantalla permitida; sin ninguna -> NO_ACCESS_PATH.
 */
export function homePathForUser(user: PermissionUser | null | undefined): string {
  if (!user) return '/login';
  if (isSuperAdmin(user)) return '/admin';
  const wanted = user.roleProfile?.homePath;
  if (wanted && Object.hasOwn(ROUTE_PERMISSIONS, wanted)) {
    const real = resolveRealPath(user, wanted);
    if (real && canAccessPath(user, real)) return real;
  }
  return firstAllowedPath(user) ?? NO_ACCESS_PATH;
}
