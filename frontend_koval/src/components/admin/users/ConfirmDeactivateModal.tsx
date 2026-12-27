'use client';

import { Loader2 } from 'lucide-react';
import ModalShell from '@/components/admin/ModalShell';
import type { AdminUser } from './types';

interface Props {
  user: AdminUser;
  busy: boolean;
  error: string | null;
  onConfirm: () => void;
  onClose: () => void;
}

/** Confirmación antes de desactivar una cuenta (activar no la pide) */
export default function ConfirmDeactivateModal({ user, busy, error, onConfirm, onClose }: Props) {
  return (
    <ModalShell title="Desactivar usuario" subtitle={user.email} onClose={onClose} busy={busy}>
      <div className="space-y-4 px-5 py-5 sm:px-6">
        <p className="text-sm text-zinc-300">
          <strong className="text-white">{user.name}</strong> no podrá iniciar sesión mientras esté inactivo. Puedes reactivarlo cuando quieras.
        </p>
        {error && <p role="alert" className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-300">{error}</p>}
        <div className="flex justify-end gap-2 border-t border-zinc-800 pt-4">
          <button type="button" onClick={onClose} disabled={busy} className="min-h-10 rounded-xl px-4 text-sm font-semibold text-zinc-400 hover:text-white disabled:opacity-50">
            Cancelar
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={busy}
            className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-rose-600 px-4 text-sm font-bold text-white transition hover:bg-rose-500 disabled:opacity-50"
          >
            {busy && <Loader2 className="h-4 w-4 animate-spin" />} Desactivar
          </button>
        </div>
      </div>
    </ModalShell>
  );
}
