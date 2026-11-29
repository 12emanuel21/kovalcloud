'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Building2, CircleAlert, ExternalLink, LogIn, Pencil, Plus, RefreshCw } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/context/AuthContext';
import NewRestaurantModal from '@/components/admin/NewRestaurantModal';
import EditOwnerModal from '@/components/admin/EditOwnerModal';
import type { AdminRestaurant, TenantUser } from '@/components/admin/types';

const API_URL = '/api';

const formatDate = (iso: string) =>
  new Date(iso).toLocaleDateString('es-CO', { day: '2-digit', month: 'short', year: 'numeric' });

export default function AdminHomePage() {
  const { token, enterAsOwner } = useAuth();
  const router = useRouter();

  // Modo Dios: operar el dashboard del cliente con la sesión del SUPERADMIN
  const handleEnterAsOwner = (restaurant: AdminRestaurant) => {
    enterAsOwner({ id: restaurant.id, name: restaurant.name, slug: restaurant.slug });
    router.push('/dashboard');
  };
  const [restaurants, setRestaurants] = useState<AdminRestaurant[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [justCreatedId, setJustCreatedId] = useState<string | null>(null);
  // Restaurante cuyo dueño se está editando (modal abierto)
  const [editing, setEditing] = useState<(AdminRestaurant & { owner: TenantUser }) | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [savingProfileId, setSavingProfileId] = useState<string | null>(null);

  /** Pedidos/día estimados y mesas: se guardan al salir del campo (vacío = sin dato) */
  const saveProfile = async (restaurant: AdminRestaurant, field: 'estimatedDailyOrders' | 'declaredTableCount', raw: string) => {
    const value = raw.trim() === '' ? null : Number(raw);
    if (value !== null && (!Number.isInteger(value) || value < 0)) {
      setError('Escribe un número entero (0 o más) o déjalo vacío.');
      return;
    }
    if (value === (restaurant[field] ?? null)) return;
    setSavingProfileId(restaurant.id);
    setError(null);
    try {
      const res = await fetch(`${API_URL}/admin/restaurants/${restaurant.id}/profile`, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ [field]: value }),
      });
      if (!res.ok) throw new Error(`No se pudo guardar el perfil de ${restaurant.name} (${res.status})`);
      const saved: Pick<AdminRestaurant, 'estimatedDailyOrders' | 'declaredTableCount'> = await res.json();
      setRestaurants((prev) => prev.map((r) => (r.id === restaurant.id ? { ...r, ...saved } : r)));
      setNotice(`Perfil de ${restaurant.name} actualizado.`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar el perfil');
    } finally {
      setSavingProfileId(null);
    }
  };

  const loadRestaurants = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`${API_URL}/admin/restaurants`, {
        cache: 'no-store',
        headers: { Authorization: `Bearer ${token}` },
      });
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
    loadRestaurants();
  }, [loadRestaurants]);

  const handleOwnerSaved = (owner: TenantUser) => {
    if (!editing) return;
    setRestaurants((prev) =>
      prev.map((r) =>
        r.id === editing.id ? { ...r, owner, users: r.users.map((u) => (u.id === owner.id ? { ...u, ...owner } : u)) } : r,
      ),
    );
    setNotice(`Dueño de ${editing.name} actualizado.`);
    setEditing(null);
  };

  const handleCreated = (created: AdminRestaurant) => {
    setModalOpen(false);
    setJustCreatedId(created.id);
    loadRestaurants();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-black tracking-tight text-white md:text-3xl">Restaurantes</h1>
          <p className="mt-1 text-sm text-zinc-400">
            Clientes de KobePOS y sus dueños. {restaurants.length > 0 && `${restaurants.length} en total.`}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={loadRestaurants}
            disabled={loading}
            className="inline-flex items-center gap-2 rounded-xl border border-zinc-700 px-3 py-2.5 text-sm text-zinc-300 transition hover:bg-zinc-800 disabled:opacity-50"
            aria-label="Recargar"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
          <button
            type="button"
            onClick={() => setModalOpen(true)}
            className="inline-flex items-center gap-2 rounded-xl bg-violet-600 px-4 py-2.5 text-sm font-bold text-white shadow-lg shadow-violet-600/20 transition hover:bg-violet-500"
          >
            <Plus className="h-4 w-4" />
            Nuevo Restaurante
          </button>
        </div>
      </div>

      {notice && (
        <div role="status" className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-sm text-emerald-300">
          {notice}
        </div>
      )}

      {error && (
        <div className="flex items-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-sm text-rose-300">
          <CircleAlert className="h-4 w-4 shrink-0" />
          {error}
        </div>
      )}

      <div className="overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-900">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1040px] text-left text-sm">
            <thead className="border-b border-zinc-800 bg-zinc-900/80 text-xs uppercase tracking-wider text-zinc-500">
              <tr>
                <th className="px-5 py-3 font-semibold">Nombre del Restaurante</th>
                <th className="px-5 py-3 font-semibold">Subdominio / Slug</th>
                <th className="px-5 py-3 font-semibold">Email del Dueño</th>
                <th className="px-3 py-3 text-center font-semibold" title="Pedidos aproximados por día (para cotizar el plan)">Pedidos/día</th>
                <th className="px-3 py-3 text-center font-semibold" title="Mesas declaradas por el local">Mesas</th>
                <th className="px-5 py-3 font-semibold">Fecha de Creación</th>
                <th className="px-5 py-3 text-right font-semibold">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800">
              {loading && restaurants.length === 0 ? (
                Array.from({ length: 3 }).map((_, i) => (
                  <tr key={i}>
                    {Array.from({ length: 7 }).map((__, j) => (
                      <td key={j} className="px-5 py-4">
                        <div className="h-4 w-3/4 animate-pulse rounded bg-zinc-800" />
                      </td>
                    ))}
                  </tr>
                ))
              ) : restaurants.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-5 py-14 text-center">
                    <Building2 className="mx-auto h-8 w-8 text-zinc-600" />
                    <p className="mt-2 text-sm text-zinc-400">Aún no hay restaurantes. Crea el primero.</p>
                  </td>
                </tr>
              ) : (
                restaurants.map((r) => (
                  <tr
                    key={r.id}
                    className={`transition-colors hover:bg-zinc-800/40 ${justCreatedId === r.id ? 'bg-violet-500/10' : ''}`}
                  >
                    <td className="px-5 py-4">
                      <p className="font-semibold text-white">{r.name}</p>
                      {r.plan?.name && <p className="text-xs text-zinc-500">{r.plan.name}</p>}
                    </td>
                    <td className="px-5 py-4">
                      <a
                        href={`/menu/${r.slug}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 font-mono text-xs text-violet-300 hover:text-violet-200"
                        title="Ver menú público"
                      >
                        {r.subdomain || r.slug}
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    </td>
                    <td className="px-5 py-4">
                      {r.owner ? (
                        <>
                          <p className="text-zinc-200">{r.owner.email}</p>
                          <p className="text-xs text-zinc-500">{r.owner.name}</p>
                        </>
                      ) : (
                        <span className="text-xs text-amber-400">Sin dueño asignado</span>
                      )}
                    </td>
                    {(['estimatedDailyOrders', 'declaredTableCount'] as const).map((field) => (
                      <td key={field} className="px-3 py-4 text-center">
                        <input
                          // Al guardar cambia el valor: la key reinicia el campo con el dato del servidor
                          key={`${field}-${r[field] ?? ''}`}
                          type="number"
                          inputMode="numeric"
                          min={0}
                          defaultValue={r[field] ?? ''}
                          placeholder="—"
                          disabled={savingProfileId === r.id}
                          onBlur={(e) => saveProfile(r, field, e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') e.currentTarget.blur();
                          }}
                          aria-label={`${field === 'estimatedDailyOrders' ? 'Pedidos aproximados por día' : 'Mesas declaradas'} de ${r.name}`}
                          className="h-10 w-20 rounded-lg border border-zinc-700 bg-zinc-950 px-2 text-center text-sm text-white outline-none focus:border-violet-500 disabled:opacity-50"
                        />
                      </td>
                    ))}
                    <td className="px-5 py-4 text-zinc-400">{formatDate(r.createdAt)}</td>
                    <td className="px-5 py-4 text-right">
                      <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          if (r.owner) setEditing({ ...r, owner: r.owner });
                          setNotice(null);
                        }}
                        disabled={!r.owner}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 px-3 py-1.5 text-xs font-semibold text-zinc-300 transition-colors hover:border-violet-500/50 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
                        title={r.owner ? `Editar el dueño de ${r.name}` : 'Este restaurante no tiene dueño asignado'}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        Editar
                      </button>
                      <button
                        type="button"
                        onClick={() => handleEnterAsOwner(r)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-orange-500/40 bg-orange-500/10 px-3 py-1.5 text-xs font-semibold text-orange-300 transition-colors hover:bg-orange-500/20 hover:text-orange-200"
                        title={`Operar el dashboard de ${r.name}`}
                      >
                        <LogIn className="h-3.5 w-3.5" />
                        Entrar como Dueño
                      </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {editing && (
        <EditOwnerModal token={token} restaurant={editing} onClose={() => setEditing(null)} onSaved={handleOwnerSaved} />
      )}

      {modalOpen && (
        <NewRestaurantModal token={token} onClose={() => setModalOpen(false)} onCreated={handleCreated} />
      )}
    </div>
  );
}
