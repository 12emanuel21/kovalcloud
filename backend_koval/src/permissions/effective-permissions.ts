import { Role } from '@prisma/client';
import type { Feature, FeatureMap } from '../plans/plan-features';
import { ADMIN_PROFILE_SLUG, defaultProfileSlugForRole, systemProfileBySlug } from './system-profiles';
import { ALL_PERMISSION_KEYS, PERMISSIONS, isPermissionKey, type PermissionKey } from './permissions.catalog';

export interface ProfileForPermissions {
  slug: string;
  permissions: readonly string[];
}

export interface EffectivePermissionsInput {
  role: Role;
  roleProfile?: ProfileForPermissions | null;
  /** Módulos del plan del restaurante (resolveFeatures); sin él no se recorta por plan */
  features?: Partial<FeatureMap> | null;
}

const hasModule = (features: Partial<FeatureMap> | null | undefined, feature: Feature | undefined) =>
  !feature || !features || features[feature] !== false;

/**
 * Permisos efectivos de un usuario (función pura):
 * - SUPERADMIN: todo el catálogo (sin recorte por plan: no pertenece a un restaurante).
 * - Perfil `admin` (o OWNER sin perfil): todo el catálogo, aunque el array guardado esté desactualizado.
 * - Con perfil: sus permisos, solo los que existen en el catálogo.
 * - Sin perfil: los del perfil del sistema que equivale al rol (OWNER -> admin, KITCHEN -> cocina).
 * Después se quitan los permisos cuyo módulo de plan el restaurante no tiene.
 */
export function effectivePermissions({ role, roleProfile, features }: EffectivePermissionsInput): PermissionKey[] {
  if (role === Role.SUPERADMIN) return [...ALL_PERMISSION_KEYS];

  const slug = roleProfile?.slug ?? defaultProfileSlugForRole(role);
  let base: readonly string[];
  if (slug === ADMIN_PROFILE_SLUG) base = ALL_PERMISSION_KEYS;
  else if (roleProfile) base = roleProfile.permissions;
  else base = (slug && systemProfileBySlug(slug)?.permissions) || [];

  const allowedByPlan = new Set<string>(
    PERMISSIONS.filter((p) => hasModule(features, 'requiredFeature' in p ? p.requiredFeature : undefined)).map((p) => p.key),
  );
  return [...new Set(base)].filter((k): k is PermissionKey => isPermissionKey(k) && allowedByPlan.has(k));
}

