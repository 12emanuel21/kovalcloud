'use client';

import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '@/context/AuthContext';
import { useSudoMode } from '@/context/SudoContext';
import { API_URL, apiErrorMessage, authHeaders } from '@/lib/admin/api';
import { PAGE_SIZE, type AdminUser, type AdminUsersPage, type UserCreate, type UserUpdate } from './types';

export interface RestaurantOption {
  id: string;
  name: string;
}

/** Listado paginado de GET /admin/users con filtros, y mutaciones (PATCH y reset de clave, con Sudo) */
export function useAdminUsers() {
  const { token, user: me } = useAuth();
  const { sudoFetch } = useSudoMode();
  const [items, setItems] = useState<AdminUser[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  // '' = todos; 'SUPERADMIN' = rol de plataforma; otro valor = id de perfil
  const [profile, setProfileState] = useState('');
  const [restaurantId, setRestaurantIdState] = useState('');
  const [restaurants, setRestaurants] = useState<RestaurantOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  // Búsqueda con debounce de 300 ms; un término nuevo vuelve a la página 1
  useEffect(() => {
    const t = setTimeout(() => {
      const value = searchInput.trim();
      if (value === search) return;
      setSearch(value);
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [searchInput, search]);

  // Opciones del filtro de empresa (una sola vez)
  useEffect(() => {
    if (!token) return;
    const ctrl = new AbortController();
    fetch(`${API_URL}/admin/restaurants`, { cache: 'no-store', headers: authHeaders(token), signal: ctrl.signal })
      .then((res) => (res.ok ? res.json() : []))
      .then((rows: RestaurantOption[]) => setRestaurants(rows.map(({ id, name }) => ({ id, name }))))
      .catch(() => undefined);
    return () => ctrl.abort();
  }, [token]);

  // Carga: AbortController descarta las respuestas de filtros/páginas anteriores
  useEffect(() => {
    if (!token) return;
    const ctrl = new AbortController();
    const params = new URLSearchParams({ page: String(page), limit: String(PAGE_SIZE) });
    if (search) params.set('search', search);
    if (profile === 'SUPERADMIN') params.set('role', 'SUPERADMIN');
    else if (profile) params.set('roleProfileId', profile);
    if (restaurantId) params.set('restaurantId', restaurantId);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- carga de datos remotos
    setLoading(true);
    setError(null);
    (async () => {
      try {
        const res = await fetch(`${API_URL}/admin/users?${params}`, { cache: 'no-store', headers: authHeaders(token), signal: ctrl.signal });
        if (!res.ok) throw new Error(await apiErrorMessage(res, `No se pudieron cargar los usuarios (${res.status})`));
        const data: AdminUsersPage = await res.json();
        setItems(data.items);
        setTotal(data.total);
        setLoading(false);
      } catch (err: unknown) {
        if (ctrl.signal.aborted) return;
        setError(err instanceof Error ? err.message : 'Error al cargar los usuarios');
        setLoading(false);
      }
    })();
    return () => ctrl.abort();
  }, [token, page, search, profile, restaurantId, reloadKey]);

  const setProfile = useCallback((value: string) => {
    setProfileState(value);
    setPage(1);
  }, []);
  const setRestaurantId = useCallback((value: string) => {
    setRestaurantIdState(value);
    setPage(1);
  }, []);
  const clearFilters = useCallback(() => {
    setSearchInput('');
    setSearch('');
    setProfileState('');
    setRestaurantIdState('');
    setPage(1);
  }, []);
  const reload = useCallback(() => setReloadKey((k) => k + 1), []);

  /** Lanza Error con el mensaje legible del backend (o de Sudo cancelado) */
  const send = useCallback(
    async (path: string, method: string, body: unknown, fallback: string) => {
      const res = await sudoFetch(`${API_URL}${path}`, { method, headers: authHeaders(token, true), body: JSON.stringify(body) });
      if (!res.ok) throw new Error(await apiErrorMessage(res, fallback));
      return res;
    },
    [sudoFetch, token],
  );

  const updateUser = useCallback(
    async (id: string, changes: UserUpdate) => {
      const res = await send(`/admin/users/${id}`, 'PATCH', changes, 'No se pudo actualizar el usuario');
      const updated: AdminUser = await res.json();
      setItems((prev) => prev.map((u) => (u.id === id ? updated : u)));
      return updated;
    },
    [send],
  );

  const createUser = useCallback(
    async (payload: UserCreate) => {
      const res = await send('/admin/users', 'POST', payload, 'No se pudo crear el usuario');
      const created: AdminUser = await res.json();
      setPage(1);
      setReloadKey((k) => k + 1);
      return created;
    },
    [send],
  );

  const resetPassword = useCallback(
    async (id: string, password: string) => {
      await send(`/admin/users/${id}/reset-password`, 'POST', { password }, 'No se pudo restablecer la clave');
    },
    [send],
  );

  const hasFilters = Boolean(searchInput || search || profile || restaurantId);

  return {
    meId: me?.id ?? null,
    items, total, page, setPage, loading, error, setError, notice, setNotice, reload,
    searchInput, setSearchInput, profile, setProfile, restaurantId, setRestaurantId, restaurants,
    clearFilters, hasFilters, createUser, updateUser, resetPassword,
  };
}
