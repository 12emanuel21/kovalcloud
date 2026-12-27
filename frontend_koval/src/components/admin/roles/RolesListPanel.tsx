'use client';

import { Plus, Users } from 'lucide-react';
import type { RoleProfile } from './types';

interface Props {
  profiles: RoleProfile[];
  selectedId: string | null;
  loading: boolean;
  onSelect: (id: string) => void;
  onCreate: () => void;
}

/** Cuadro izquierdo: perfiles seleccionables + alta de perfil */
export default function RolesListPanel({ profiles, selectedId, loading, onSelect, onCreate }: Props) {
  return (
    <section aria-label="Perfiles de rol" className="space-y-3 rounded-2xl border border-zinc-800 bg-zinc-900 p-4">
      <button
        type="button"
        onClick={onCreate}
        className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-violet-600 px-4 text-sm font-bold text-white shadow-lg shadow-violet-600/20 transition hover:bg-violet-500"
      >
        <Plus className="h-4 w-4" /> Nuevo Perfil
      </button>

      {loading && profiles.length === 0 ? (
        <div className="space-y-2" aria-hidden>
          {[0, 1, 2].map((i) => <div key={i} className="h-14 animate-pulse rounded-xl bg-zinc-800" />)}
        </div>
      ) : (
        <ul className="space-y-1.5">
          {profiles.map((p) => {
            const active = p.id === selectedId;
            return (
              <li key={p.id}>
                <button
                  type="button"
                  onClick={() => onSelect(p.id)}
                  aria-pressed={active}
                  className={`flex min-h-12 w-full items-center justify-between gap-3 rounded-xl border px-3 py-2 text-left transition-colors ${
                    active ? 'border-violet-500/60 bg-violet-500/10' : 'border-zinc-800 hover:border-violet-500/40 hover:bg-zinc-800/40'
                  }`}
                >
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-semibold text-white" title={p.name}>{p.name}</span>
                    <span className="mt-0.5 inline-block rounded-full border border-zinc-700 px-1.5 py-px text-[10px] font-medium text-zinc-400">
                      {p.isSystem ? 'Sistema' : 'Personalizado'}
                    </span>
                  </span>
                  <span className="inline-flex shrink-0 items-center gap-1 text-xs text-zinc-400" title={`${p._count.users} usuario(s) con este perfil`}>
                    <Users className="h-3.5 w-3.5" aria-hidden /> {p._count.users}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}

      <p className="border-t border-zinc-800 pt-3 text-xs text-zinc-500">SuperAdmin es un rol de plataforma protegido y no se edita aquí.</p>
    </section>
  );
}
