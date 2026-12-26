'use client';

import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '@/context/AuthContext';
import { API_URL, apiErrorMessage, authHeaders } from '@/lib/admin/api';
import type { AdminSupportTicket, SupportTicket } from '@/lib/support-tickets';

/** GET /admin/tickets (todos los restaurantes) y PATCH /restaurants/:id/tickets/:ticketId con el local del ticket */
export function useAdminTickets() {
  const { token } = useAuth();
  const [tickets, setTickets] = useState<AdminSupportTicket[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  const fetchTickets = useCallback(async (): Promise<AdminSupportTicket[]> => {
    const res = await fetch(`${API_URL}/admin/tickets`, { cache: 'no-store', headers: authHeaders(token) });
    if (!res.ok) throw new Error(await apiErrorMessage(res, 'No se pudieron cargar los tickets'));
    return res.json();
  }, [token]);

  // Carga inicial: setState solo en callbacks de la promesa
  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    fetchTickets()
      .then((data) => {
        if (!cancelled) setTickets(data);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'No se pudieron cargar los tickets');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [token, fetchTickets]);

  const reload = async () => {
    setLoading(true);
    setError(null);
    try {
      setTickets(await fetchTickets());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudieron cargar los tickets');
    } finally {
      setLoading(false);
    }
  };

  const updateTicket = async (ticket: AdminSupportTicket, changes: Partial<Pick<SupportTicket, 'status' | 'priority'>>) => {
    setUpdatingId(ticket.id);
    setError(null);
    try {
      const res = await fetch(`${API_URL}/restaurants/${ticket.restaurant.id}/tickets/${ticket.id}`, {
        method: 'PATCH',
        headers: authHeaders(token, true),
        body: JSON.stringify(changes),
      });
      if (!res.ok) throw new Error(await apiErrorMessage(res, 'No se pudo actualizar el ticket'));
      const updated: SupportTicket = await res.json();
      // El PATCH no incluye el restaurante: se conserva el que ya teníamos
      setTickets((prev) => prev.map((t) => (t.id === updated.id ? { ...t, ...updated } : t)));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo actualizar el ticket');
    } finally {
      setUpdatingId(null);
    }
  };

  return { tickets, loading, error, updatingId, reload, updateTicket };
}
