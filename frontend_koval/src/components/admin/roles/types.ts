export type BaseRole = 'OWNER' | 'KITCHEN';

export interface PermissionDef {
  key: string;
  label: string;
  /** Módulo del plan del que depende (p. ej. analytics, stockTracking, reservations) */
  requiredFeature?: string;
}

export interface PermissionGroupDef {
  group: string;
  permissions: PermissionDef[];
}

/** Perfil de rol de GET /admin/roles */
export interface RoleProfile {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  baseRole: BaseRole;
  homePath: string;
  permissions: string[];
  isSystem: boolean;
  createdAt: string;
  updatedAt: string;
  _count: { users: number };
}

export interface RolesResponse {
  catalog: PermissionGroupDef[];
  profiles: RoleProfile[];
}

/** Cambios editables de un perfil (borrador local) */
export interface RoleDraft {
  name: string;
  description: string;
  homePath: string;
  permissions: string[];
}

export interface RoleCreate {
  name: string;
  description?: string;
  baseRole: 'KITCHEN';
  homePath: string;
  permissions: string[];
}

export const ADMIN_SLUG = 'admin';

/** Pantallas de inicio válidas del backend con su etiqueta legible */
export const HOME_PATH_OPTIONS = [
  { value: '/dashboard', label: 'Panel (/dashboard)' },
  { value: '/dashboard/orders', label: 'Pedidos (/dashboard/orders)' },
  { value: '/caja', label: 'Caja (/caja)' },
  { value: '/kitchen', label: 'Cocina (/kitchen)' },
] as const;

export const draftFromProfile = (p: RoleProfile): RoleDraft => ({
  name: p.name,
  description: p.description ?? '',
  homePath: p.homePath,
  permissions: [...p.permissions],
});
