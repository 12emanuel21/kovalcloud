'use client';

import React, { useState } from 'react';
import { Loader2 } from 'lucide-react';
import ModalShell from '@/components/admin/ModalShell';
import { useRestaurantBranches } from './useRestaurantBranches';
import type { RoleProfile } from '@/components/admin/roles/types';
import { ROLE_LABELS, inputClass, type AdminUser, type UserUpdate } from './types';

interface Props {
  user: AdminUser;
  profiles: RoleProfile[];
  isSelf: boolean;
  onSubmit: (changes: UserUpdate) => Promise<void>;
  onClose: () => void;
}

const labelClass = 'mb-1.5 block text-xs font-semibold text-zinc-300';

/** Editar usuario (PATCH /admin/users/:id): envía solo los campos que cambiaron */
export default function EditUserModal({ user, profiles, isSelf, onSubmit, onClose }: Props) {
  const [name, setName] = useState(user.name);
  const [email, setEmail] = useState(user.email);
  const [branchId, setBranchId] = useState(user.branch?.id ?? '');
  const [isActive, setIsActive] = useState(user.isActive);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isSuper = user.role === 'SUPERADMIN';
  // Sin perfil asignado (cuentas antiguas): el perfil de sistema equivalente a su rol
  const fallbackSlug = user.role === 'OWNER' ? 'admin' : 'cocina';
  const initialProfileId = user.roleProfile?.id ?? profiles.find((p) => p.slug === fallbackSlug)?.id ?? '';
  const [profileChoice, setProfileChoice] = useState<string | null>(null);
  const profileId = profileChoice ?? initialProfileId;
  const profile = profiles.find((p) => p.id === profileId) ?? null;
  const baseRole = profile?.baseRole ?? (user.role === 'OWNER' ? 'OWNER' : 'KITCHEN');
  const roleLocked = isSuper || isSelf;
  const restaurantId = user.restaurant?.id;
  const showBranch = !isSuper && baseRole === 'KITCHEN' && !!restaurantId;

  // Sedes del restaurante del usuario (incluye inactivas para mostrar la asignada)
  const { branches, failed: branchesFailed } = useRestaurantBranches(restaurantId, showBranch, true);

  const changes: UserUpdate = {};
  if (name.trim() !== user.name) changes.name = name.trim();
  if (email.trim().toLowerCase() !== user.email) changes.email = email.trim().toLowerCase();
  if (!roleLocked && profileId && profileId !== initialProfileId) changes.roleProfileId = profileId;
  if (!isSuper) {
    const targetBranch = baseRole === 'KITCHEN' ? branchId || null : null;
    if (targetBranch !== (user.branch?.id ?? null)) changes.branchId = targetBranch;
  }
  if (!isSelf && isActive !== user.isActive) changes.isActive = isActive;
  const hasChanges = Object.keys(changes).length > 0;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!hasChanges) return onClose();
    setSaving(true);
    setError(null);
    try {
      await onSubmit(changes);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'No se pudo actualizar el usuario');
      setSaving(false);
    }
  };

  return (
    <ModalShell title="Editar usuario" subtitle={user.restaurant?.name ?? 'Plataforma'} onClose={onClose} busy={saving}>
      <form onSubmit={handleSubmit} className="space-y-4 px-5 py-5 sm:px-6">
        <div>
          <label htmlFor="eu-name" className={labelClass}>Nombre</label>
          <input id="eu-name" required maxLength={100} value={name} onChange={(e) => setName(e.target.value)} className={inputClass} />
        </div>
        <div>
          <label htmlFor="eu-email" className={labelClass}>Email (inicio de sesión)</label>
          <input id="eu-email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} className={inputClass} />
        </div>
        <div>
          <label htmlFor="eu-profile" className={labelClass}>Perfil</label>
          <select
            id="eu-profile"
            value={isSuper ? 'SUPERADMIN' : profileId}
            disabled={roleLocked}
            onChange={(e) => setProfileChoice(e.target.value)}
            className={inputClass}
            title={isSuper ? 'El rol de un SuperAdmin no se puede cambiar' : isSelf ? 'No puedes cambiar tu propio perfil' : undefined}
          >
            {isSuper ? (
              <option value="SUPERADMIN">{ROLE_LABELS.SUPERADMIN}</option>
            ) : (
              profiles.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)
            )}
          </select>
        </div>

        {showBranch && (
          <div>
            <label htmlFor="eu-branch" className={labelClass}>Sede</label>
            {branchesFailed || (!branches && !user.branch) ? (
              <div className="flex min-h-10 items-center justify-between gap-3 rounded-xl border border-zinc-700 px-3.5 text-sm text-zinc-300">
                <span id="eu-branch" className="truncate">
                  {branchId ? user.branch?.name ?? 'Sede asignada' : branches ? 'Sin sede' : 'Cargando sedes...'}
                </span>
                {branchId && (
                  <button type="button" onClick={() => setBranchId('')} className="min-h-10 shrink-0 text-xs font-semibold text-violet-300 hover:text-violet-200">
                    Quitar sede
                  </button>
                )}
              </div>
            ) : (
              <select id="eu-branch" value={branchId} onChange={(e) => setBranchId(e.target.value)} className={inputClass} disabled={!branches}>
                <option value="">Sin sede</option>
                {(branches ?? (user.branch ? [{ id: user.branch.id, name: user.branch.name, isActive: true }] : []))
                  .filter((b) => b.isActive || b.id === branchId)
                  .map((b) => (
                    <option key={b.id} value={b.id}>{b.name}{b.isActive ? '' : ' (inactiva)'}</option>
                  ))}
              </select>
            )}
          </div>
        )}

        <label className={`flex min-h-10 items-center gap-3 text-sm ${isSelf ? 'text-zinc-500' : 'text-zinc-200'}`} title={isSelf ? 'No puedes desactivar tu propia cuenta' : undefined}>
          <input type="checkbox" checked={isActive} disabled={isSelf} onChange={(e) => setIsActive(e.target.checked)} className="h-4 w-4 accent-violet-500" />
          Cuenta activa
        </label>

        {error && <p role="alert" className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-300">{error}</p>}

        <div className="flex justify-end gap-2 border-t border-zinc-800 pt-4">
          <button type="button" onClick={onClose} disabled={saving} className="min-h-10 rounded-xl px-4 text-sm font-semibold text-zinc-400 hover:text-white disabled:opacity-50">
            Cancelar
          </button>
          <button
            type="submit"
            disabled={saving || !hasChanges}
            className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-violet-600 px-4 text-sm font-bold text-white transition hover:bg-violet-500 disabled:opacity-50"
          >
            {saving && <Loader2 className="h-4 w-4 animate-spin" />} {saving ? 'Guardando...' : 'Guardar cambios'}
          </button>
        </div>
      </form>
    </ModalShell>
  );
}
