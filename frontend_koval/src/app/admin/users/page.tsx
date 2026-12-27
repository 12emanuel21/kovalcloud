'use client';

import { useState } from 'react';
import { CircleAlert, Plus, RefreshCw } from 'lucide-react';
import ConfirmDeactivateModal from '@/components/admin/users/ConfirmDeactivateModal';
import CreateUserModal from '@/components/admin/users/CreateUserModal';
import EditUserModal from '@/components/admin/users/EditUserModal';
import ResetPasswordModal from '@/components/admin/users/ResetPasswordModal';
import { useRoleProfiles } from '@/components/admin/roles/useRoleProfiles';
import UsersFilters from '@/components/admin/users/UsersFilters';
import UsersTable from '@/components/admin/users/UsersTable';
import { useAdminUsers } from '@/components/admin/users/useAdminUsers';
import type { AdminUser, UserUpdate } from '@/components/admin/users/types';

/** SuperAdmin › Usuarios: buscar, editar, restablecer clave y activar/desactivar cuentas de toda la plataforma */
export default function AdminUsersPage() {
  const h = useAdminUsers();
  const { profiles } = useRoleProfiles();
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<AdminUser | null>(null);
  const [resetting, setResetting] = useState<AdminUser | null>(null);
  const [deactivating, setDeactivating] = useState<AdminUser | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmError, setConfirmError] = useState<string | null>(null);

  const toggleActive = async (user: AdminUser) => {
    if (user.isActive) {
      setConfirmError(null);
      return setDeactivating(user);
    }
    h.setError(null);
    try {
      await h.updateUser(user.id, { isActive: true });
      h.setNotice(`${user.name} activado.`);
    } catch (err: unknown) {
      h.setError(err instanceof Error ? err.message : 'No se pudo activar el usuario');
    }
  };

  const confirmDeactivate = async () => {
    if (!deactivating) return;
    setBusy(true);
    try {
      await h.updateUser(deactivating.id, { isActive: false });
      h.setNotice(`${deactivating.name} desactivado.`);
      setDeactivating(null);
    } catch (err: unknown) {
      setConfirmError(err instanceof Error ? err.message : 'No se pudo desactivar el usuario');
    } finally {
      setBusy(false);
    }
  };

  const saveEdit = async (changes: UserUpdate) => {
    if (!editing) return;
    await h.updateUser(editing.id, changes);
    h.setNotice(`${editing.name} actualizado.`);
    setEditing(null);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-black tracking-tight text-white">Usuarios</h1>
          <p className="mt-1 text-sm text-zinc-400">Cuentas de dueños, cocina y SuperAdmins de toda la plataforma.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={h.reload}
            disabled={h.loading}
            className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border border-zinc-700 px-4 text-sm font-semibold text-zinc-300 hover:border-violet-500/50 hover:text-white disabled:opacity-50"
          >
            <RefreshCw className={`h-4 w-4 ${h.loading ? 'animate-spin' : ''}`} /> Actualizar
          </button>
          <button
            type="button"
            onClick={() => setCreating(true)}
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-violet-600 px-4 text-sm font-bold text-white shadow-lg shadow-violet-600/20 transition hover:bg-violet-500"
          >
            <Plus className="h-4 w-4" /> Nuevo Usuario
          </button>
        </div>
      </div>

      {h.notice && (
        <p role="status" className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-300">{h.notice}</p>
      )}
      {h.error && (
        <p role="alert" className="flex items-start gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-300">
          <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" /> {h.error}
        </p>
      )}

      <UsersFilters
        searchInput={h.searchInput} onSearch={h.setSearchInput}
        profile={h.profile} onProfile={h.setProfile} profiles={profiles}
        restaurantId={h.restaurantId} onRestaurant={h.setRestaurantId} restaurants={h.restaurants}
        hasFilters={h.hasFilters} onClear={h.clearFilters}
      />
      <UsersTable
        users={h.items} loading={h.loading} meId={h.meId} page={h.page} total={h.total} hasFilters={h.hasFilters}
        onPage={h.setPage} onEdit={setEditing} onResetPassword={setResetting} onToggleActive={toggleActive}
      />

      {creating && <CreateUserModal restaurants={h.restaurants} profiles={profiles} onSubmit={h.createUser} onClose={() => setCreating(false)} />}
      {editing && <EditUserModal user={editing} profiles={profiles} isSelf={editing.id === h.meId} onSubmit={saveEdit} onClose={() => setEditing(null)} />}
      {resetting && (
        <ResetPasswordModal
          user={resetting}
          onSubmit={(password) => h.resetPassword(resetting.id, password)}
          onClose={() => setResetting(null)}
        />
      )}
      {deactivating && (
        <ConfirmDeactivateModal user={deactivating} busy={busy} error={confirmError} onConfirm={confirmDeactivate} onClose={() => setDeactivating(null)} />
      )}
    </div>
  );
}
