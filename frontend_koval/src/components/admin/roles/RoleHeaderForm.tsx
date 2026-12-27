'use client';

import { inputClass } from '@/components/admin/users/types';
import { HOME_PATH_OPTIONS, type RoleDraft, type RoleProfile } from './types';

interface Props {
  profile: RoleProfile;
  draft: RoleDraft;
  disabled: boolean;
  onChange: (partial: Partial<RoleDraft>) => void;
}

const labelClass = 'mb-1.5 block text-xs font-semibold text-zinc-300';

/** Nombre (solo perfiles personalizados), descripción, pantalla inicial y conteo de usuarios */
export default function RoleHeaderForm({ profile, draft, disabled, onChange }: Props) {
  const knownPath = HOME_PATH_OPTIONS.some((o) => o.value === draft.homePath);
  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
      <div>
        <label htmlFor="role-name" className={labelClass}>Nombre</label>
        <input
          id="role-name"
          maxLength={60}
          value={draft.name}
          disabled={disabled || profile.isSystem}
          title={profile.isSystem ? 'El nombre de un perfil del sistema no se puede cambiar' : undefined}
          onChange={(e) => onChange({ name: e.target.value })}
          className={inputClass}
        />
      </div>
      <div>
        <label htmlFor="role-home" className={labelClass}>Pantalla inicial</label>
        <select id="role-home" value={draft.homePath} disabled={disabled} onChange={(e) => onChange({ homePath: e.target.value })} className={inputClass}>
          {!knownPath && <option value={draft.homePath}>{draft.homePath}</option>}
          {HOME_PATH_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      </div>
      <div className="md:col-span-2">
        <label htmlFor="role-desc" className={labelClass}>Descripción</label>
        <textarea
          id="role-desc"
          rows={2}
          maxLength={200}
          value={draft.description}
          disabled={disabled}
          onChange={(e) => onChange({ description: e.target.value })}
          className={`${inputClass} resize-y`}
        />
      </div>
      <p className="text-xs text-zinc-500 md:col-span-2">
        {profile._count.users} usuario(s) con este perfil · Rol base: {profile.baseRole === 'OWNER' ? 'Dueño' : 'Cocina'}
      </p>
    </div>
  );
}
