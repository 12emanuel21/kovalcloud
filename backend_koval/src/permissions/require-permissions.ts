import { ForbiddenException } from '@nestjs/common';
import { PERMISSIONS, type PermissionKey } from './permissions.catalog';

const labelOf = (key: PermissionKey) => PERMISSIONS.find((p) => p.key === key)?.label ?? key;

/**
 * Lógica única de autorización por permisos (AND): la usan JwtAuthGuard (con los permisos ya
 * cargados en req.user, sin otra consulta a la BD) y PermissionsGuard. Lanza 403 si falta alguno.
 */
export function assertPermissions(granted: readonly string[] | null | undefined, required: readonly PermissionKey[]): void {
  const have = new Set<string>(granted ?? []);
  const missing = required.filter((key) => !have.has(key));
  if (missing.length > 0) {
    throw new ForbiddenException(`Tu perfil no tiene el permiso requerido: ${missing.map((k) => `${labelOf(k)} (${k})`).join(', ')}`);
  }
}

/** true si el usuario (permisos efectivos ya calculados) tiene todos los permisos indicados */
export const hasPermissions = (granted: readonly string[] | null | undefined, ...required: PermissionKey[]): boolean => {
  const have = new Set<string>(granted ?? []);
  return required.every((key) => have.has(key));
};
