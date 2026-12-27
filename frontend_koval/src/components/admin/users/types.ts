import type { UserRole } from '@/lib/roles';

// Roles y etiquetas salen de lib/roles.ts (única fuente)
export { ROLE_LABELS } from '@/lib/roles';
export type AdminUserRole = UserRole;

/** Fila de GET /admin/users */
export interface AdminUser {
  id: string;
  name: string;
  email: string;
  role: AdminUserRole;
  isActive: boolean;
  isTwoFactorEnabled: boolean;
  createdAt: string;
  restaurant: { id: string; name: string; slug: string } | null;
  branch: { id: string; name: string } | null;
  roleProfile: { id: string; slug: string; name: string; homePath: string } | null;
}

/** Cuerpo parcial de PATCH /admin/users/:id */
export interface UserUpdate {
  name?: string;
  email?: string;
  roleProfileId?: string;
  branchId?: string | null;
  isActive?: boolean;
}

/** Cuerpo de POST /admin/users (el restaurantId lo elige el SuperAdmin; el backend valida) */
export interface UserCreate {
  name: string;
  email: string;
  password: string;
  roleProfileId: string;
  restaurantId: string;
  branchId?: string;
}

export interface AdminUsersPage {
  items: AdminUser[];
  total: number;
  page: number;
  limit: number;
}

export const PAGE_SIZE = 25;

export const inputClass =
  'w-full min-h-10 rounded-xl border border-zinc-700 bg-zinc-950 px-3.5 py-2 text-sm text-white placeholder-zinc-600 outline-none transition focus:border-violet-500 disabled:cursor-not-allowed disabled:opacity-50';
