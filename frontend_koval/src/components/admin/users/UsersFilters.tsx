'use client';

import { Search, X } from 'lucide-react';
import type { RestaurantOption } from './useAdminUsers';
import { ROLE_LABELS, inputClass, type AdminUserRole } from './types';

interface Props {
  searchInput: string;
  onSearch: (value: string) => void;
  role: AdminUserRole | '';
  onRole: (value: AdminUserRole | '') => void;
  restaurantId: string;
  onRestaurant: (value: string) => void;
  restaurants: RestaurantOption[];
  hasFilters: boolean;
  onClear: () => void;
}

const labelClass = 'mb-1 block text-xs font-semibold text-zinc-400';

/** Buscador + filtros por empresa y cargo; cualquier cambio vuelve a la página 1 (lo hace el hook) */
export default function UsersFilters({ searchInput, onSearch, role, onRole, restaurantId, onRestaurant, restaurants, hasFilters, onClear }: Props) {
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
        <label htmlFor="users-role" className={labelClass}>Cargo / Rol</label>
        <select id="users-role" value={role} onChange={(e) => onRole(e.target.value as AdminUserRole | '')} className={inputClass}>
          <option value="">Todos</option>
          {(['SUPERADMIN', 'OWNER', 'KITCHEN'] as const).map((r) => (
            <option key={r} value={r}>{ROLE_LABELS[r]}</option>
          ))}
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
