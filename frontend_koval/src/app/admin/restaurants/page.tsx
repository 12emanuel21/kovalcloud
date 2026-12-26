'use client';

import React, { Suspense, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { CircleAlert, Plus, RefreshCw } from 'lucide-react';
import { useGodMode } from '@/lib/admin/useGodMode';
import NewRestaurantModal from '@/components/admin/NewRestaurantModal';
import EditOwnerModal from '@/components/admin/EditOwnerModal';
import ModulesModal from '@/components/admin/restaurants/ModulesModal';
import RestaurantsTable from '@/components/admin/restaurants/RestaurantsTable';
import { useAdminRestaurants } from '@/components/admin/restaurants/useAdminRestaurants';
import type { AdminRestaurant, TenantUser } from '@/components/admin/types';

/** SuperAdmin › Restaurantes: concentra la gestión (plan, módulos, perfil comercial y dueño) */
export default function AdminRestaurantsPage() {
  // useSearchParams exige Suspense para que el resto de la página pueda prerenderizarse
  return (
    <Suspense fallback={null}>
      <RestaurantsContent />
    </Suspense>
  );
}

function RestaurantsContent() {
  const godMode = useGodMode();
  const { token, restaurants, loading, error, setError, notice, setNotice, reload, patchRestaurant } = useAdminRestaurants();
  const focusId = useSearchParams().get('id');
  const [modalOpen, setModalOpen] = useState(false);
  const [justCreatedId, setJustCreatedId] = useState<string | null>(null);
  // Restaurante cuyo dueño se está editando y restaurante cuyos módulos se editan (modales abiertos)
  const [editing, setEditing] = useState<(AdminRestaurant & { owner: TenantUser }) | null>(null);
  const [modulesFor, setModulesFor] = useState<AdminRestaurant | null>(null);

  const handleOwnerSaved = (owner: TenantUser) => {
    if (!editing) return;
    const users = editing.users.map((u) => (u.id === owner.id ? { ...u, ...owner } : u));
    patchRestaurant(editing.id, { owner, users });
    setNotice(`Dueño de ${editing.name} actualizado.`);
    setEditing(null);
  };

  const handleCreated = (created: AdminRestaurant) => {
    setModalOpen(false);
    setJustCreatedId(created.id);
    reload();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-black tracking-tight text-white md:text-3xl">Restaurantes</h1>
          <p className="mt-1 text-sm text-zinc-400">
            Clientes de KobePOS: plan, módulos, perfil comercial y dueño. {restaurants.length > 0 && `${restaurants.length} en total.`}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={reload}
            disabled={loading}
            className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-zinc-700 px-3 text-sm text-zinc-300 transition hover:bg-zinc-800 disabled:opacity-50"
            aria-label="Recargar"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
          <button
            type="button"
            onClick={() => setModalOpen(true)}
            className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-violet-600 px-4 text-sm font-bold text-white shadow-lg shadow-violet-600/20 transition hover:bg-violet-500"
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
        <div role="alert" className="flex items-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-sm text-rose-300">
          <CircleAlert className="h-4 w-4 shrink-0" />
          {error}
        </div>
      )}

      <RestaurantsTable
        restaurants={restaurants}
        loading={loading}
        token={token}
        highlightId={justCreatedId ?? focusId}
        onEditOwner={(r) => {
          if (r.owner) setEditing({ ...r, owner: r.owner });
          setNotice(null);
        }}
        onModules={setModulesFor}
        onGodMode={godMode}
        onPatch={(id, patch) => {
          patchRestaurant(id, patch);
          setError(null);
        }}
        onError={setError}
      />

      {editing && <EditOwnerModal token={token} restaurant={editing} onClose={() => setEditing(null)} onSaved={handleOwnerSaved} />}
      {modalOpen && <NewRestaurantModal token={token} onClose={() => setModalOpen(false)} onCreated={handleCreated} />}
      {modulesFor && (
        <ModulesModal
          restaurant={modulesFor}
          token={token}
          onClose={() => setModulesFor(null)}
          onSaved={(patch) => patchRestaurant(modulesFor.id, patch)}
        />
      )}
    </div>
  );
}
