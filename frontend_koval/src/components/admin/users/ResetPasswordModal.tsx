'use client';

import React, { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { isValidPassword } from '@/lib/admin/password';
import PasswordField from './PasswordField';
import ModalShell from '@/components/admin/ModalShell';
import type { AdminUser } from './types';

interface Props {
  user: AdminUser;
  onSubmit: (password: string) => Promise<void>;
  onClose: () => void;
}

/** Restablecer la clave de un usuario (POST /admin/users/:id/reset-password). Tras guardar, la deja visible para copiarla. */
export default function ResetPasswordModal({ user, onSubmit, onClose }: Props) {
  const [password, setPassword] = useState('');
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const valid = isValidPassword(password);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!valid || saving) return;
    setSaving(true);
    setError(null);
    try {
      await onSubmit(password);
      setDone(true);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'No se pudo restablecer la clave');
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModalShell title="Restablecer clave" subtitle={`${user.name} · ${user.email}`} onClose={onClose} busy={saving}>
      <form onSubmit={handleSubmit} className="space-y-4 px-5 py-5 sm:px-6">
        <PasswordField
          id="reset-password"
          label="Nueva clave"
          value={password}
          onChange={setPassword}
          readOnly={done}
          forceShow={done}
          onCopyError={setError}
          hint="Se cerrarán todas las sesiones abiertas de este usuario: compártele la clave por un canal seguro."
        />

        {done && <p role="status" className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-300">Clave restablecida. Cópiala ahora: no se volverá a mostrar.</p>}
        {error && <p role="alert" className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-300">{error}</p>}

        <div className="flex justify-end gap-2 border-t border-zinc-800 pt-4">
          <button type="button" onClick={onClose} disabled={saving} className="min-h-10 rounded-xl px-4 text-sm font-semibold text-zinc-400 hover:text-white disabled:opacity-50">
            {done ? 'Cerrar' : 'Cancelar'}
          </button>
          {!done && (
            <button
              type="submit"
              disabled={saving || !valid}
              className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-violet-600 px-4 text-sm font-bold text-white transition hover:bg-violet-500 disabled:opacity-50"
            >
              {saving && <Loader2 className="h-4 w-4 animate-spin" />} {saving ? 'Guardando...' : 'Restablecer'}
            </button>
          )}
        </div>
      </form>
    </ModalShell>
  );
}
