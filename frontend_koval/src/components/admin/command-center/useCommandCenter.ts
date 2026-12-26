'use client';

import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '@/context/AuthContext';
import { API_URL, apiErrorMessage, authHeaders } from '@/lib/admin/api';
import type { CommandCenter } from '../types';

const REFRESH_MS = 30_000;
const LOAD_ERROR = 'No se pudo cargar el Centro de Mando';

/** GET /superadmin/command-center: carga inicial y refresco cada 30 s (el radar refleja caídas y reconexiones) */
export function useCommandCenter() {
  const { token } = useAuth();
  const [data, setData] = useState<CommandCenter | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    if (!token) return null;
    const res = await fetch(`${API_URL}/superadmin/command-center`, { cache: 'no-store', headers: authHeaders(token) });
    if (!res.ok) throw new Error(await apiErrorMessage(res, LOAD_ERROR));
    return (await res.json()) as CommandCenter;
  }, [token]);

  const refresh = useCallback(async () => {
    setRefreshing(true);
    try {
      const next = await load();
      if (next) {
        setData(next);
        setError(null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : LOAD_ERROR);
    } finally {
      setRefreshing(false);
    }
  }, [load]);

  useEffect(() => {
    let cancelled = false;
    const run = () =>
      load()
        .then((next) => {
          if (!cancelled && next) {
            setData(next);
            setError(null);
          }
        })
        .catch((err: unknown) => {
          if (!cancelled) setError(err instanceof Error ? err.message : LOAD_ERROR);
        });
    run();
    const interval = setInterval(run, REFRESH_MS);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [load]);

  return { data, error, refreshing, refresh };
}
