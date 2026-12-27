'use client';

import { Loader2, Trash2 } from 'lucide-react';
import PermissionGroup from './PermissionGroup';
import RoleHeaderForm from './RoleHeaderForm';
import { ADMIN_SLUG, type PermissionGroupDef, type RoleDraft, type RoleProfile } from './types';

interface Props {
  profile: RoleProfile;
  draft: RoleDraft;
  catalog: PermissionGroupDef[];
  dirty: boolean;
  saving: boolean;
  onChange: (partial: Partial<RoleDraft>) => void;
  onToggle: (keys: string[], on: boolean) => void;
  onSave: () => void;
  onDiscard: () => void;
  onDelete: () => void;
}

/** Cuadro derecho: datos del perfil + matriz de permisos agrupada */
export default function PermissionsMatrixPanel({ profile, draft, catalog, dirty, saving, onChange, onToggle, onSave, onDiscard, onDelete }: Props) {
  const isAdmin = profile.slug === ADMIN_SLUG;
  const hasUsers = profile._count.users > 0;
  const deleteBlocked = profile.isSystem || hasUsers;
  const deleteReason = profile.isSystem
    ? 'Los perfiles del sistema no se pueden eliminar'
    : hasUsers ? `Tiene ${profile._count.users} usuario(s) asignados: reasígnalos antes de eliminar` : 'Eliminar perfil';
  const checked = new Set(isAdmin ? catalog.flatMap((g) => g.permissions.map((p) => p.key)) : draft.permissions);

  const confirmDelete = () => {
    if (window.confirm(`¿Eliminar el perfil "${profile.name}"? Esta acción no se puede deshacer.`)) onDelete();
  };

  return (
    <section aria-label={`Permisos de ${profile.name}`} className="min-w-0 space-y-5 rounded-2xl border border-zinc-800 bg-zinc-900 p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-bold text-white">{profile.name}</h2>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={confirmDelete}
            disabled={deleteBlocked || saving}
            title={deleteReason}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-zinc-700 px-3 text-sm font-semibold text-rose-300 transition-colors hover:border-rose-500/50 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:border-zinc-700"
          >
            <Trash2 className="h-4 w-4" /> Eliminar
          </button>
          {dirty && (
            <button type="button" onClick={onDiscard} disabled={saving} className="min-h-10 rounded-xl px-3 text-sm font-semibold text-zinc-400 hover:text-white disabled:opacity-50">
              Descartar
            </button>
          )}
          <button
            type="button"
            onClick={onSave}
            disabled={!dirty || saving}
            className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-violet-600 px-4 text-sm font-bold text-white transition hover:bg-violet-500 disabled:opacity-50"
          >
            {saving && <Loader2 className="h-4 w-4 animate-spin" />} {saving ? 'Guardando...' : 'Guardar cambios'}
          </button>
        </div>
      </div>

      <RoleHeaderForm profile={profile} draft={draft} disabled={saving} onChange={onChange} />

      {isAdmin && (
        <p className="rounded-xl border border-sky-500/30 bg-sky-500/10 px-3.5 py-2.5 text-xs text-sky-300">
          El Administrador siempre mantiene acceso completo al restaurante.
        </p>
      )}

      <div className="space-y-3">
        {catalog.map((g) => (
          <PermissionGroup key={g.group} group={g} checked={checked} locked={isAdmin || saving} onToggle={onToggle} />
        ))}
      </div>
    </section>
  );
}
