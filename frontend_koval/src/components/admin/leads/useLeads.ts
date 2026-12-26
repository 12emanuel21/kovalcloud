'use client';

import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '@/context/AuthContext';
import { API_URL, apiErrorMessage, authHeaders } from '@/lib/admin/api';
import type { Lead, LeadFilter, LeadStatus, LeadsResponse } from './leads-constants';

/** GET /superadmin/leads (filtro por estado + búsqueda) y PATCH /superadmin/leads/:id (estado y notas) */
export function useLeads() {
  const { token } = useAuth();
  const [data, setData] = useState<LeadsResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<LeadFilter>('ALL');
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [savingId, setSavingId] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  // La búsqueda se aplica al dejar de escribir
  useEffect(() => {
    const timer = setTimeout(() => setQuery(search.trim()), 350);
    return () => clearTimeout(timer);
  }, [search]);

  const fetchLeads = useCallback(async (): Promise<LeadsResponse> => {
    const params = new URLSearchParams();
    if (filter !== 'ALL') params.set('status', filter);
    if (query) params.set('q', query);
    const res = await fetch(`${API_URL}/superadmin/leads${params.size ? `?${params}` : ''}`, { cache: 'no-store', headers: authHeaders(token) });
    if (!res.ok) throw new Error(await apiErrorMessage(res, 'No se pudieron cargar los interesados'));
    return res.json();
  }, [token, filter, query]);

  // setState solo en los callbacks de la promesa
  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    fetchLeads()
      .then((next) => {
        if (cancelled) return;
        setData(next);
        setError(null);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'No se pudieron cargar los interesados');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [token, fetchLeads, reloadKey]);

  const patchLead = async (lead: Lead, patch: { status?: LeadStatus; notes?: string }) => {
    setSavingId(lead.id);
    setError(null);
    try {
      const res = await fetch(`${API_URL}/superadmin/leads/${lead.id}`, {
        method: 'PATCH',
        headers: authHeaders(token, true),
        body: JSON.stringify(patch),
      });
      if (!res.ok) throw new Error(await apiErrorMessage(res, 'No se pudo guardar el cambio'));
      const saved = (await res.json()) as Lead;
      setData((prev) => {
        if (!prev) return prev;
        const counts = { ...prev.counts };
        if (saved.status !== lead.status) {
          counts[lead.status] = Math.max(0, counts[lead.status] - 1);
          counts[saved.status] += 1;
        }
        // Si hay filtro de estado y el interesado ya no aplica, sale de la lista
        const leads =
          filter !== 'ALL' && saved.status !== filter ? prev.leads.filter((l) => l.id !== saved.id) : prev.leads.map((l) => (l.id === saved.id ? saved : l));
        return { ...prev, leads, counts };
      });
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar el cambio');
      return false;
    } finally {
      setSavingId(null);
    }
  };

  return { data, error, loading, filter, setFilter, search, setSearch, query, savingId, patchLead, reload: () => setReloadKey((k) => k + 1) };
}
