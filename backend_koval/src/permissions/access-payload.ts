import type { Role } from '@prisma/client';
import { resolveFeatures } from '../plans/plan-features';
import { effectivePermissions, type ProfileForPermissions } from './effective-permissions';

export interface RoleProfileSummary {
  id: string;
  slug: string;
  name: string;
  homePath: string;
}

/** Datos de acceso para login y /auth/me: permisos efectivos y resumen del perfil (sin secretos) */
export function accessPayload(user: {
  role: Role;
  roleProfile: (ProfileForPermissions & RoleProfileSummary) | null;
  restaurant?: { planTier?: unknown; enabledFeatures?: unknown } | null;
}) {
  const { roleProfile } = user;
  return {
    permissions: effectivePermissions({
      role: user.role,
      roleProfile,
      features: user.restaurant ? resolveFeatures(user.restaurant) : null,
    }) as string[],
    roleProfile: roleProfile ? { id: roleProfile.id, slug: roleProfile.slug, name: roleProfile.name, homePath: roleProfile.homePath } : null,
  };
}
