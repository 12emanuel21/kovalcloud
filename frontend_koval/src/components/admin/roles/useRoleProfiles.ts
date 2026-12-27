'use client';

import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '@/context/AuthContext';
import { API_URL, apiErrorMessage, authHeaders } from '@/lib/admin/api';
import type { RolesResponse } from './types';

/** Lectura de GET /admin/roles (catálogo + perfiles). Única fuente del fetch: la usan Roles y Usuarios. */
export function useRoleProfiles(enabled = true) {
  const { token } = useAuth();
  const [data, setData] = useState<RolesResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (!enabled || !token) return;
    const ctrl = new AbortController();
    (async () => {
      try {
        const res = await fetch(`${API_URL}/admin/roles`, { cache: 'no-store', headers: authHeaders(token), signal: ctrl.signal });
        if (!res.ok) throw new Error(await apiErrorMessage(res, `No se pudieron cargar los perfiles (${res.status})`));
        setData(await res.json());
        setError(null);
      } catch (err: unknown) {
        if (ctrl.signal.aborted) return;
        setError(err instanceof Error ? err.message : 'Error al cargar los perfiles');
      } finally {
        if (!ctrl.signal.aborted) setLoading(false);
      }
    })();
    return () => ctrl.abort();
  }, [enabled, token, reloadKey]);

  const reload = useCallback(() => setReloadKey((k) => k + 1), []);
  return { profiles: data?.profiles ?? [], catalog: data?.catalog ?? [], loading, error, reload };
}
