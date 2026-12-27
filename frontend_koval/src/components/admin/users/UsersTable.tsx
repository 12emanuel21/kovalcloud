'use client';

import { ExternalLink, KeyRound, Pencil, Power, Users } from 'lucide-react';
import { formatDateShort } from '@/lib/admin/format';
import UsersPagination from './UsersPagination';
import { ROLE_LABELS, type AdminUser, type AdminUserRole } from './types';

interface Props {
  users: AdminUser[];
  loading: boolean;
  meId: string | null;
  page: number;
  total: number;
  hasFilters: boolean;
  onPage: (page: number) => void;
  onEdit: (user: AdminUser) => void;
  onResetPassword: (user: AdminUser) => void;
  onToggleActive: (user: AdminUser) => void;
}

const COLS = 5;
const actionClass =
  'inline-flex min-h-10 items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs whitespace-nowrap font-semibold transition-colors border-zinc-700 text-zinc-300 hover:border-violet-500/50 hover:text-white disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:border-zinc-700 disabled:hover:text-zinc-300';
const ROLE_BADGE: Record<AdminUserRole, string> = {
  SUPERADMIN: 'border-violet-500/40 bg-violet-500/10 text-violet-300',
  OWNER: 'border-sky-500/40 bg-sky-500/10 text-sky-300',
  KITCHEN: 'border-amber-500/40 bg-amber-500/10 text-amber-300',
};

/** Tabla compacta de usuarios (sin scroll horizontal a 1280px; overflow-x solo de respaldo) */
export default function UsersTable({ users, loading, meId, page, total, hasFilters, onPage, onEdit, onResetPassword, onToggleActive }: Props) {
  return (
    <div className="overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-900">
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-zinc-800 bg-zinc-900/80 text-xs uppercase tracking-wider text-zinc-500">
            <tr>
              <th className="px-3 py-3 font-semibold">Usuario</th>
              <th className="px-3 py-3 font-semibold">Empresa</th>
              <th className="px-3 py-3 font-semibold whitespace-nowrap">Perfil</th>
              <th className="px-3 py-3 font-semibold whitespace-nowrap">Estado / Creación</th>
              <th className="px-3 py-3 text-right font-semibold">Acciones</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-800">
            {loading && users.length === 0 ? (
              Array.from({ length: 5 }).map((_, i) => (
                <tr key={i}>
                  {Array.from({ length: COLS }).map((__, j) => (
                    <td key={j} className="px-3 py-4"><div className="h-4 w-3/4 animate-pulse rounded bg-zinc-800" /></td>
                  ))}
                </tr>
              ))
            ) : users.length === 0 ? (
              <tr>
                <td colSpan={COLS} className="px-3 py-14 text-center">
                  <Users className="mx-auto h-8 w-8 text-zinc-600" />
                  <p className="mt-2 text-sm text-zinc-400">{hasFilters ? 'Ningún usuario coincide con los filtros.' : 'Aún no hay usuarios.'}</p>
                </td>
              </tr>
            ) : (
              users.map((u) => {
                const isMe = u.id === meId;
                return (
                  <tr key={u.id} className={`transition-colors hover:bg-zinc-800/40 ${loading ? 'opacity-60' : ''}`}>
                    <td className="px-3 py-3">
                      <p className="max-w-[220px] truncate font-semibold text-white" title={u.name}>
                        {u.name}{isMe && <span className="ml-1.5 text-[11px] font-medium text-zinc-500">(tú)</span>}
                      </p>
                      <p className="max-w-[220px] truncate text-xs text-zinc-500" title={u.email}>{u.email}</p>
                    </td>
                    <td className="px-3 py-3">
                      {u.restaurant ? (
                        <>
                          <p className="max-w-[170px] truncate text-zinc-200" title={u.restaurant.name}>{u.restaurant.name}</p>
                          <a
                            href={`/menu/${u.restaurant.slug}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex max-w-[170px] items-center gap-1 font-mono text-xs text-violet-300 hover:text-violet-200"
                            title="Ver menú público"
                          >
                            <span className="truncate">{u.restaurant.slug}</span>
                            <ExternalLink className="h-3 w-3 shrink-0" />
                          </a>
                        </>
                      ) : (
                        <span className="rounded-full border border-zinc-700 px-2 py-0.5 text-xs text-zinc-400">Plataforma</span>
                      )}
                    </td>
                    <td className="px-3 py-3">
                      <span title={u.roleProfile?.name ?? ROLE_LABELS[u.role]}
                        className={`inline-block max-w-[150px] truncate rounded-full border px-2 py-0.5 text-xs font-semibold ${ROLE_BADGE[u.role]}`}>{u.roleProfile?.name ?? ROLE_LABELS[u.role]}</span>
                      {u.branch && <p className="mt-0.5 max-w-[130px] truncate text-xs text-zinc-500" title={`Sede: ${u.branch.name}`}>{u.branch.name}</p>}
                    </td>
                    <td className="px-3 py-3">
                      <span
                        className={`inline-block rounded-full border px-2 py-0.5 text-xs font-semibold ${
                          u.isActive ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300' : 'border-rose-500/40 bg-rose-500/10 text-rose-300'
                        }`}
                      >
                        {u.isActive ? 'Activo' : 'Inactivo'}
                      </span>
                      <p className="mt-0.5 whitespace-nowrap text-xs text-zinc-500">{formatDateShort(u.createdAt)}</p>
                    </td>
                    <td className="px-3 py-3">
                      <div className="flex items-center justify-end gap-1.5">
                        <button type="button" onClick={() => onEdit(u)} className={actionClass} title={`Editar a ${u.name}`}>
                          <Pencil className="h-3.5 w-3.5" /> Editar
                        </button>
                        <button
                          type="button"
                          onClick={() => onResetPassword(u)}
                          disabled={isMe}
                          className={actionClass}
                          title={isMe ? 'No puedes restablecer tu propia clave desde aquí' : `Restablecer la clave de ${u.name}`}
                        >
                          <KeyRound className="h-3.5 w-3.5" /> Clave
                        </button>
                        <button
                          type="button"
                          onClick={() => onToggleActive(u)}
                          disabled={isMe}
                          className={actionClass}
                          title={isMe ? 'No puedes desactivar tu propia cuenta' : u.isActive ? `Desactivar a ${u.name}` : `Activar a ${u.name}`}
                        >
                          <Power className="h-3.5 w-3.5" /> {u.isActive ? 'Desactivar' : 'Activar'}
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
      <UsersPagination page={page} total={total} loading={loading} onPage={onPage} />
    </div>
  );
}
