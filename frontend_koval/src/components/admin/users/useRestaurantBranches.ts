'use client';

import { useEffect, useState } from 'react';
import { useAuth } from '@/context/AuthContext';
import { API_URL, authHeaders } from '@/lib/admin/api';

export interface BranchOption {
  id: string;
  name: string;
  isActive: boolean;
}

/** Sedes de un restaurante (GET /restaurants/:id/branches, permitido al SUPERADMIN). `enabled` evita la carga; por defecto solo devuelve sedes activas. */
export function useRestaurantBranches(restaurantId: string | undefined, enabled = true, includeInactive = false) {
  const { token } = useAuth();
  const [state, setState] = useState<{ id: string; branches: BranchOption[] | null; failed: boolean } | null>(null);

  useEffect(() => {
    if (!enabled || !restaurantId || !token) return;
    const ctrl = new AbortController();
    fetch(`${API_URL}/restaurants/${restaurantId}/branches`, { headers: authHeaders(token), signal: ctrl.signal })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error('branches'))))
      .then((rows: BranchOption[]) =>
        setState({ id: restaurantId, branches: rows.map((b) => ({ ...b, isActive: b.isActive !== false })).filter((b) => includeInactive || b.isActive), failed: false }),
      )
      .catch(() => !ctrl.signal.aborted && setState({ id: restaurantId, branches: null, failed: true }));
    return () => ctrl.abort();
  }, [enabled, restaurantId, token, includeInactive]);

  const current = state && state.id === restaurantId ? state : null;
  return { branches: enabled ? current?.branches ?? null : null, failed: enabled && !!current?.failed, loading: enabled && !!restaurantId && !current };
}
