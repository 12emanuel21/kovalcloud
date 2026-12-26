'use client';

import React, { useState } from 'react';
import { Check, Copy, Eye, EyeOff, Loader2, Wand2 } from 'lucide-react';
import ModalShell from './ModalShell';
import { inputClass, type AdminUser } from './types';

interface Props {
  user: AdminUser;
  onSubmit: (password: string) => Promise<void>;
  onClose: () => void;
}

// Sin caracteres ambiguos (0/O, 1/l/I)
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';

/** Clave aleatoria segura (crypto.getRandomValues con rechazo para evitar sesgo) */
function generatePassword(length = 14): string {
  const limit = 256 - (256 % ALPHABET.length);
  let out = '';
  while (out.length < length) {
    for (const byte of crypto.getRandomValues(new Uint8Array(length * 2))) {
      if (byte < limit && out.length < length) out += ALPHABET[byte % ALPHABET.length];
    }
  }
  return out;
}

/** Restablecer la clave de un usuario (POST /admin/users/:id/reset-password). Tras guardar, la deja visible para copiarla. */
export default function ResetPasswordModal({ user, onSubmit, onClose }: Props) {
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [copied, setCopied] = useState(false);
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const valid = password.length >= 8 && password.length <= 72;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(password);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError('No se pudo copiar automáticamente: selecciónala y cópiala a mano.');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!valid || saving) return;
    setSaving(true);
    setError(null);
    try {
      await onSubmit(password);
      setDone(true);
      setShow(true);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'No se pudo restablecer la clave');
    } finally {
      setSaving(false);
    }
  };

  const iconBtn = 'inline-flex min-h-10 min-w-10 items-center justify-center gap-1.5 rounded-xl border border-zinc-700 px-3 text-xs font-semibold text-zinc-300 hover:border-violet-500/50 hover:text-white disabled:opacity-40';

  return (
    <ModalShell title="Restablecer clave" subtitle={`${user.name} · ${user.email}`} onClose={onClose} busy={saving}>
      <form onSubmit={handleSubmit} className="space-y-4 px-5 py-5 sm:px-6">
        <div>
          <label htmlFor="reset-password" className="mb-1.5 block text-xs font-semibold text-zinc-300">Nueva clave</label>
          <div className="flex gap-2">
            <div className="relative min-w-0 flex-1">
              <input
                id="reset-password"
                type={show ? 'text' : 'password'}
                minLength={8}
                maxLength={72}
                autoComplete="new-password"
                readOnly={done}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className={`${inputClass} pr-11 font-mono`}
              />
              <button
                type="button"
                onClick={() => setShow((v) => !v)}
                aria-label={show ? 'Ocultar clave' : 'Mostrar clave'}
                className="absolute inset-y-0 right-0 flex w-10 items-center justify-center text-zinc-500 hover:text-zinc-300"
              >
                {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
            <button type="button" onClick={() => { setPassword(generatePassword()); setShow(true); setCopied(false); }} disabled={done} className={iconBtn}>
              <Wand2 className="h-4 w-4" /> Generar
            </button>
            <button type="button" onClick={copy} disabled={!password} className={iconBtn} aria-label="Copiar clave">
              {copied ? <Check className="h-4 w-4 text-emerald-400" /> : <Copy className="h-4 w-4" />}
              <span className="hidden sm:inline">{copied ? 'Copiada' : 'Copiar'}</span>
            </button>
          </div>
          <p className="mt-1.5 text-[11px] text-zinc-500">
            {password && !valid ? 'Debe tener entre 8 y 72 caracteres.' : 'Entre 8 y 72 caracteres.'} Se cerrarán todas las sesiones abiertas de este usuario:
            compártele la clave por un canal seguro.
          </p>
        </div>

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
