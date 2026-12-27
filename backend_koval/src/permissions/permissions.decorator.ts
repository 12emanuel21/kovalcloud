import { SetMetadata } from '@nestjs/common';
import type { PermissionKey } from './permissions.catalog';

export const PERMISSIONS_KEY = 'requiredPermissions';

/** El endpoint exige TODOS los permisos indicados (lo verifica PermissionsGuard, tras JwtAuthGuard) */
export const RequirePermissions = (...keys: PermissionKey[]) => SetMetadata(PERMISSIONS_KEY, keys);
