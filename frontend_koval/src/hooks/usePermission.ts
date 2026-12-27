'use client';

import { useAuth } from '@/context/AuthContext';
import { hasPermission, type PermissionKey } from '@/lib/permissions';

/** ¿El usuario en sesión tiene este permiso? (solo UX: el backend lo vuelve a validar) */
export function usePermission(key: PermissionKey): boolean {
  const { user } = useAuth();
  return hasPermission(user, key);
}

/** Variante para varios permisos: const can = useCan(); can('orders.cancel') */
export function useCan(): (key: PermissionKey) => boolean {
  const { user } = useAuth();
  return (key) => hasPermission(user, key);
}
