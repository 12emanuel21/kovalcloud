import { Role } from '@prisma/client';
import { ALL_PERMISSION_KEYS, type PermissionKey } from './permissions.catalog';

export interface SystemProfileDef {
  /** UUID fijo: el mismo que inserta la migración SQL */
  readonly id: string;
  readonly slug: string;
  readonly name: string;
  readonly description: string;
  /** Rol base (compatibilidad): los endpoints de restaurante se autorizan por permisos del perfil, no por rol */
  readonly baseRole: Role;
  readonly homePath: string;
  readonly permissions: readonly PermissionKey[];
}

export const ADMIN_PROFILE_SLUG = 'admin';

/**
 * Perfiles del sistema. La migración `role_profiles` los inserta con estos mismos ids y permisos.
 * - Caja es KITCHEN a propósito: con baseRole OWNER heredaría acceso de dueño en los endpoints por rol.
 * - Cocina: pedidos (listar/detalle/estado/despacho/envío/archivar, sin importes);
 *   menú: disponibilidad y stock diario.
 */
export const SYSTEM_PROFILES: readonly SystemProfileDef[] = [
  {
    id: '6f1c0a10-0000-4000-8000-000000000001',
    slug: ADMIN_PROFILE_SLUG,
    name: 'Administrador',
    description: 'Acceso total al restaurante',
    baseRole: Role.OWNER,
    homePath: '/dashboard',
    permissions: ALL_PERMISSION_KEYS,
  },
  {
    id: '6f1c0a10-0000-4000-8000-000000000002',
    slug: 'caja',
    name: 'Caja',
    description: 'Cobro y toma de pedidos en caja',
    baseRole: Role.KITCHEN,
    homePath: '/caja',
    permissions: ['pos.use', 'orders.view', 'orders.manage', 'menu.view'],
  },
  {
    id: '6f1c0a10-0000-4000-8000-000000000003',
    slug: 'cocina',
    name: 'Cocina',
    description: 'Pantalla de cocina y preparación de pedidos',
    baseRole: Role.KITCHEN,
    homePath: '/kitchen',
    permissions: ['kds.view', 'orders.view', 'orders.manage', 'menu.view', 'inventory.manage'],
  },
];

export const systemProfileBySlug = (slug: string) => SYSTEM_PROFILES.find((p) => p.slug === slug);

/** Perfil del sistema que corresponde a un rol cuando el usuario no tiene perfil asignado */
export const defaultProfileSlugForRole = (role: Role): string | null =>
  role === Role.OWNER ? 'admin' : role === Role.KITCHEN ? 'cocina' : null;

/** Id fijo del perfil del sistema equivalente a un rol (el mismo que inserta la migración) */
export const defaultProfileIdForRole = (role: Role): string | null => {
  const slug = defaultProfileSlugForRole(role);
  return (slug && systemProfileBySlug(slug)?.id) || null;
};
