'use client';

import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '@/context/AuthContext';
import { API_URL, authHeaders } from '@/lib/admin/api';
import type { AdminRestaurant } from '../types';

/** GET /admin/restaurants y actualización local de filas tras guardar (plan, módulos, perfil, dueño) */
export function useAdminRestaurants() {
  const { token } = useAuth();
  const [restaurants, setRestaurants] = useState<AdminRestaurant[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const reload = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`${API_URL}/admin/restaurants`, { cache: 'no-store', headers: authHeaders(token) });
      if (!res.ok) throw new Error(`No se pudieron cargar los restaurantes (${res.status})`);
      setRestaurants(await res.json());
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Error al cargar los restaurantes');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- carga inicial de datos remotos
    reload();
  }, [reload]);

  const patchRestaurant = useCallback(
    (id: string, patch: Partial<AdminRestaurant>) => setRestaurants((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r))),
    [],
  );

  return { token, restaurants, loading, error, setError, notice, setNotice, reload, patchRestaurant };
}
