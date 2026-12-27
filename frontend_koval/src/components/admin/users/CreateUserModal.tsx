'use client';

import React, { useMemo, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { isValidPassword } from '@/lib/admin/password';
import CreateUserSuccess from './CreateUserSuccess';
import ModalShell from '@/components/admin/ModalShell';
import PasswordField from './PasswordField';
import type { RoleProfile } from '@/components/admin/roles/types';
import { inputClass, type AdminUser, type UserCreate } from './types';
import type { RestaurantOption } from './useAdminUsers';
import { useRestaurantBranches } from './useRestaurantBranches';

interface Props {
  restaurants: RestaurantOption[];
  profiles: RoleProfile[];
  onSubmit: (payload: UserCreate) => Promise<AdminUser>;
  onClose: () => void;
}

const labelClass = 'mb-1.5 block text-xs font-semibold text-zinc-300';
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Crear usuario (POST /admin/users): Dueño o Cocina de un restaurante. Al crear muestra las credenciales. */
export default function CreateUserModal({ restaurants, profiles, onSubmit, onClose }: Props) {
  const [restaurantId, setRestaurantId] = useState('');
  const [filter, setFilter] = useState('');
  const [profileChoice, setProfileChoice] = useState(''); // '' = por defecto (cocina)
  const [branchChoice, setBranchChoice] = useState<string | null>(null); // null = sin tocar
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<{ user: AdminUser; password: string } | null>(null);

  const profile = profiles.find((p) => p.id === profileChoice) ?? profiles.find((p) => p.slug === 'cocina') ?? null;
  const showBranch = profile?.baseRole === 'KITCHEN' && !!restaurantId;
  const { branches, failed, loading } = useRestaurantBranches(restaurantId || undefined, showBranch);
  const branchId = branchChoice ?? (branches?.length === 1 ? branches[0].id : '');

  const options = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return [...restaurants]
      .filter((r) => !q || r.name.toLowerCase().includes(q) || r.id === restaurantId)
      .sort((a, b) => a.name.localeCompare(b.name, 'es'));
  }, [restaurants, filter, restaurantId]);

  const validationError = !restaurantId ? 'Elige un restaurante.'
    : !profile ? 'Elige un perfil.'
    : !name.trim() ? 'Escribe el nombre.'
    : !EMAIL_RE.test(email.trim()) ? 'Escribe un correo válido.'
    : !isValidPassword(password) ? 'La clave debe tener entre 8 y 72 caracteres.'
    : null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    if (validationError || !profile) return setError(validationError ?? 'Elige un perfil.');
    setSaving(true);
    setError(null);
    try {
      const payload: UserCreate = { name: name.trim(), email: email.trim().toLowerCase(), password, roleProfileId: profile.id, restaurantId };
      if (showBranch && branchId) payload.branchId = branchId;
      const user = await onSubmit(payload);
      setCreated({ user, password });
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'No se pudo crear el usuario');
    } finally {
      setSaving(false);
    }
  };

  if (created) {
    return (
      <ModalShell title="Usuario creado" subtitle={created.user.email} onClose={onClose}>
        <CreateUserSuccess user={created.user} password={created.password} onDone={onClose} />
      </ModalShell>
    );
  }

  return (
    <ModalShell title="Nuevo usuario" subtitle="Asigna restaurante y perfil de permisos" onClose={onClose} busy={saving}>
      <form onSubmit={handleSubmit} noValidate className="space-y-4 px-5 py-5 sm:px-6">
        <div>
          <label htmlFor="cu-restaurant" className={labelClass}>Restaurante</label>
          <input
            type="search"
            aria-label="Filtrar restaurantes"
            placeholder="Buscar restaurante..."
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            className={`${inputClass} mb-2`}
          />
          <select
            id="cu-restaurant"
            value={restaurantId}
            onChange={(e) => { setRestaurantId(e.target.value); setBranchChoice(null); }}
            className={inputClass}
          >
            <option value="">Selecciona un restaurante</option>
            {options.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select>
        </div>

        <div>
          <label htmlFor="cu-profile" className={labelClass}>Perfil</label>
          <select
            id="cu-profile"
            value={profile?.id ?? ''}
            onChange={(e) => { setProfileChoice(e.target.value); setBranchChoice(null); }}
            className={inputClass}
          >
            {profiles.length === 0 && <option value="">Cargando perfiles...</option>}
            {profiles.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </div>

        {showBranch && (
          <div>
            <label htmlFor="cu-branch" className={labelClass}>Sede (opcional)</label>
            {loading ? (
              <p className="flex min-h-10 items-center text-sm text-zinc-400">Cargando sedes...</p>
            ) : failed ? (
              <p className="flex min-h-10 items-center text-sm text-amber-300">No se pudieron cargar las sedes; se creará sin sede.</p>
            ) : branches && branches.length > 0 ? (
              <select id="cu-branch" value={branchId} onChange={(e) => setBranchChoice(e.target.value)} className={inputClass}>
                <option value="">Sin sede (ve todos los pedidos)</option>
                {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
            ) : (
              <p id="cu-branch" className="flex min-h-10 items-center text-sm text-zinc-400">Sin sedes: verá todos los pedidos</p>
            )}
          </div>
        )}

        <div>
          <label htmlFor="cu-name" className={labelClass}>Nombre</label>
          <input id="cu-name" required maxLength={100} autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} className={inputClass} />
        </div>
        <div>
          <label htmlFor="cu-email" className={labelClass}>Correo (inicio de sesión)</label>
          <input id="cu-email" type="email" required autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} className={inputClass} />
        </div>
        <PasswordField id="cu-password" label="Contraseña inicial" value={password} onChange={setPassword} onCopyError={setError} hint="Compártela por un canal seguro." />

        {error && <p role="alert" className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-300">{error}</p>}

        <div className="flex justify-end gap-2 border-t border-zinc-800 pt-4">
          <button type="button" onClick={onClose} disabled={saving} className="min-h-10 rounded-xl px-4 text-sm font-semibold text-zinc-400 hover:text-white disabled:opacity-50">
            Cancelar
          </button>
          <button type="submit" disabled={saving} className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-violet-600 px-4 text-sm font-bold text-white transition hover:bg-violet-500 disabled:opacity-50">
            {saving && <Loader2 className="h-4 w-4 animate-spin" />} {saving ? 'Creando...' : 'Crear usuario'}
          </button>
        </div>
      </form>
    </ModalShell>
  );
}
