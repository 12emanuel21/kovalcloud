'use client';

import React, { useState } from 'react';
import { Loader2 } from 'lucide-react';
import ModalShell from '@/components/admin/ModalShell';
import { inputClass } from '@/components/admin/users/types';
import { HOME_PATH_OPTIONS, type RoleCreate } from './types';

interface Props {
  onSubmit: (payload: RoleCreate) => Promise<unknown>;
  onClose: () => void;
}

const labelClass = 'mb-1.5 block text-xs font-semibold text-zinc-300';
// Los perfiles personalizados son operativos: no ofrecen la vista de Administrador
const CREATE_HOMES = HOME_PATH_OPTIONS.filter((o) => ['/dashboard', '/caja', '/kitchen'].includes(o.value));

/** Alta de perfil personalizado (POST /admin/roles) con permisos vacíos */
export default function CreateRoleModal({ onSubmit, onClose }: Props) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [homePath, setHomePath] = useState('/caja');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    if (!name.trim()) return setError('Escribe el nombre del perfil.');
    setSaving(true);
    setError(null);
    try {
      const payload: RoleCreate = { name: name.trim(), baseRole: 'KITCHEN', homePath, permissions: [] };
      if (description.trim()) payload.description = description.trim();
      await onSubmit(payload);
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'No se pudo crear el perfil');
      setSaving(false);
    }
  };

  return (
    <ModalShell title="Nuevo perfil" subtitle="Perfil personalizado de restaurante" onClose={onClose} busy={saving}>
      <form onSubmit={handleSubmit} noValidate className="space-y-4 px-5 py-5 sm:px-6">
        <div>
          <label htmlFor="cr-name" className={labelClass}>Nombre</label>
          <input id="cr-name" required maxLength={60} autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} className={inputClass} />
        </div>
        <div>
          <label htmlFor="cr-desc" className={labelClass}>Descripción (opcional)</label>
          <textarea id="cr-desc" rows={2} maxLength={200} value={description} onChange={(e) => setDescription(e.target.value)} className={`${inputClass} resize-y`} />
        </div>
        <div>
          <label htmlFor="cr-home" className={labelClass}>Pantalla inicial</label>
          <select id="cr-home" value={homePath} onChange={(e) => setHomePath(e.target.value)} className={inputClass}>
            {CREATE_HOMES.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </div>
        <p className="text-xs text-zinc-500">Por ahora los perfiles personalizados son operativos (rol base Cocina). Luego podrás marcar sus permisos.</p>

        {error && <p role="alert" className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-300">{error}</p>}

        <div className="flex justify-end gap-2 border-t border-zinc-800 pt-4">
          <button type="button" onClick={onClose} disabled={saving} className="min-h-10 rounded-xl px-4 text-sm font-semibold text-zinc-400 hover:text-white disabled:opacity-50">Cancelar</button>
          <button type="submit" disabled={saving} className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-violet-600 px-4 text-sm font-bold text-white transition hover:bg-violet-500 disabled:opacity-50">
            {saving && <Loader2 className="h-4 w-4 animate-spin" />} {saving ? 'Creando...' : 'Crear perfil'}
          </button>
        </div>
      </form>
    </ModalShell>
  );
}
