'use client';

import { Search, X } from 'lucide-react';
import type { RestaurantOption } from './useAdminUsers';
import type { RoleProfile } from '@/components/admin/roles/types';
import { ROLE_LABELS, inputClass } from './types';

interface Props {
  searchInput: string;
  onSearch: (value: string) => void;
  profile: string;
  onProfile: (value: string) => void;
  profiles: RoleProfile[];
  restaurantId: string;
  onRestaurant: (value: string) => void;
  restaurants: RestaurantOption[];
  hasFilters: boolean;
  onClear: () => void;
}

const labelClass = 'mb-1 block text-xs font-semibold text-zinc-400';

/** Buscador + filtros por empresa y perfil; cualquier cambio vuelve a la página 1 (lo hace el hook) */
export default function UsersFilters({ searchInput, onSearch, profile, onProfile, profiles, restaurantId, onRestaurant, restaurants, hasFilters, onClear }: Props) {
  return (
    <div className="grid grid-cols-1 gap-3 rounded-2xl border border-zinc-800 bg-zinc-900 p-4 md:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_240px_180px_auto] xl:items-end">
      <div className="md:col-span-2 xl:col-span-1">
        <label htmlFor="users-search" className={labelClass}>Buscar</label>
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" aria-hidden />
          <input
            id="users-search"
            type="search"
            maxLength={100}
            value={searchInput}
            onChange={(e) => onSearch(e.target.value)}
            placeholder="Buscar por nombre, correo o restaurante"
            className={`${inputClass} pl-9`}
          />
        </div>
      </div>
      <div>
        <label htmlFor="users-restaurant" className={labelClass}>Empresa (Restaurante)</label>
        <select id="users-restaurant" value={restaurantId} onChange={(e) => onRestaurant(e.target.value)} className={inputClass}>
          <option value="">Todas</option>
          {restaurants.map((r) => (
            <option key={r.id} value={r.id}>{r.name}</option>
          ))}
        </select>
      </div>
      <div>
        <label htmlFor="users-profile" className={labelClass}>Perfil</label>
        <select id="users-profile" value={profile} onChange={(e) => onProfile(e.target.value)} className={inputClass}>
          <option value="">Todos</option>
          <option value="SUPERADMIN">{ROLE_LABELS.SUPERADMIN}</option>
          {profiles.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </div>
      <button
        type="button"
        onClick={onClear}
        disabled={!hasFilters}
        className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl border border-zinc-700 px-3 text-xs font-semibold whitespace-nowrap text-zinc-300 transition-colors hover:border-violet-500/50 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
      >
        <X className="h-3.5 w-3.5" /> Limpiar filtros
      </button>
    </div>
  );
}
