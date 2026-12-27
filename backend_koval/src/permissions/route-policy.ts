import { Role } from '@prisma/client';
import { ROLES_KEY } from '../auth/decorators/roles.decorator';
import { SESSION_ACCESS_KEY } from '../auth/decorators/session-access.decorator';
import { PERMISSIONS_KEY } from './permissions.decorator';
import type { PermissionKey } from './permissions.catalog';

/** Política de acceso declarada por una ruta autenticada */
export type RoutePolicy =
  | { kind: 'permissions'; keys: PermissionKey[] }
  | { kind: 'superadmin'; roles: Role[] }
  | { kind: 'session' };

/** Lector de metadatos (Reflector.get o Reflect.getMetadata), para compartir la lógica con el test estructural */
export type MetadataReader = (key: string, target: object) => unknown;

/** Política declarada EN un objetivo (handler o clase); una marca de permisos manda sobre las demás */
function policyOn(read: MetadataReader, target: object): RoutePolicy | null {
  const keys = read(PERMISSIONS_KEY, target) as PermissionKey[] | undefined;
  if (keys && keys.length > 0) return { kind: 'permissions', keys };
  const roles = read(ROLES_KEY, target) as Role[] | undefined;
  if (roles && roles.length > 0 && roles.every((role) => role === Role.SUPERADMIN)) return { kind: 'superadmin', roles };
  if (read(SESSION_ACCESS_KEY, target)) return { kind: 'session' };
  return null;
}

/**
 * Política efectiva de una ruta: la del handler si declara alguna (así @SessionAccess() o permisos
 * propios sustituyen a los de la clase); si no, la de la clase; si no, null (la ruta no tiene política).
 * @Roles(OWNER, SUPERADMIN) y similares NO cuentan como política: solo @Roles de solo SUPERADMIN.
 */
export function resolveRoutePolicy(read: MetadataReader, handler: object, cls: object): RoutePolicy | null {
  return policyOn(read, handler) ?? policyOn(read, cls);
}
