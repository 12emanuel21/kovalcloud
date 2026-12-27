'use client';

import { useState } from 'react';
import { CircleAlert, RefreshCw } from 'lucide-react';
import CreateRoleModal from '@/components/admin/roles/CreateRoleModal';
import PermissionsMatrixPanel from '@/components/admin/roles/PermissionsMatrixPanel';
import RolesListPanel from '@/components/admin/roles/RolesListPanel';
import { useAdminRoles } from '@/components/admin/roles/useAdminRoles';

/** SuperAdmin › Roles y Permisos: perfiles de rol de restaurante y su matriz de permisos */
export default function AdminRolesPage() {
  const h = useAdminRoles();
  const [creating, setCreating] = useState(false);
  const error = h.error ?? h.loadError;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-black tracking-tight text-white">Roles y Permisos</h1>
          <p className="mt-1 text-sm text-zinc-400">Define qué puede hacer cada perfil dentro de los restaurantes.</p>
        </div>
        <button
          type="button"
          onClick={h.reload}
          disabled={h.loading}
          className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border border-zinc-700 px-4 text-sm font-semibold text-zinc-300 hover:border-violet-500/50 hover:text-white disabled:opacity-50"
        >
          <RefreshCw className={`h-4 w-4 ${h.loading ? 'animate-spin' : ''}`} /> Actualizar
        </button>
      </div>

      {h.notice && <p role="status" className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-300">{h.notice}</p>}
      {error && (
        <p role="alert" className="flex items-start gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-300">
          <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" /> {error}
        </p>
      )}

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[320px_minmax(0,1fr)]">
        <RolesListPanel profiles={h.profiles} selectedId={h.selected?.id ?? null} loading={h.loading} onSelect={h.select} onCreate={() => setCreating(true)} />
        {h.selected && h.draft && (
          <PermissionsMatrixPanel
            key={h.selected.id}
            profile={h.selected}
            draft={h.draft}
            catalog={h.catalog}
            dirty={h.dirty}
            saving={h.saving}
            onChange={h.patchDraft}
            onToggle={h.togglePermissions}
            onSave={h.save}
            onDiscard={h.discard}
            onDelete={h.remove}
          />
        )}
      </div>

      {creating && <CreateRoleModal onSubmit={h.create} onClose={() => setCreating(false)} />}
    </div>
  );
}
