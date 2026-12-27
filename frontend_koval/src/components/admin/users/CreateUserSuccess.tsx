'use client';

import { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import PasswordField from './PasswordField';
import { ROLE_LABELS, type AdminUser } from './types';

interface Props {
  user: AdminUser;
  password: string;
  onDone: () => void;
}

/** Confirmación tras crear: credenciales listas para copiar (la clave no se vuelve a mostrar) */
export default function CreateUserSuccess({ user, password, onDone }: Props) {
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const copyCredentials = async () => {
    const text = `Acceso a KobePOS\nCorreo: ${user.email}\nContraseña: ${password}\nIngresa en ${window.location.origin}/login`;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError('No se pudo copiar automáticamente: copia los datos a mano.');
    }
  };

  const rows: [string, string][] = [
    ['Nombre', user.name],
    ['Restaurante', user.restaurant?.name ?? 'Plataforma'],
    ['Cargo', ROLE_LABELS[user.role]],
    ['Correo', user.email],
  ];

  return (
    <div className="space-y-4 px-5 py-5 sm:px-6">
      <p role="status" className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-300">
        Usuario creado. Copia las credenciales ahora: la clave no se volverá a mostrar.
      </p>
      <dl className="space-y-2 text-sm">
        {rows.map(([k, v]) => (
          <div key={k} className="flex justify-between gap-4">
            <dt className="shrink-0 text-zinc-500">{k}</dt>
            <dd className="min-w-0 break-words text-right text-zinc-100">{v}</dd>
          </div>
        ))}
      </dl>
      <PasswordField id="created-password" label="Contraseña inicial" value={password} onChange={() => undefined} readOnly forceShow onCopyError={setError} />
      {error && <p role="alert" className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-300">{error}</p>}
      <div className="flex flex-col-reverse gap-2 border-t border-zinc-800 pt-4 sm:flex-row sm:justify-end">
        <button type="button" onClick={copyCredentials} className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border border-zinc-700 px-4 text-sm font-semibold text-zinc-200 hover:border-violet-500/50 hover:text-white">
          {copied ? <Check className="h-4 w-4 text-emerald-400" /> : <Copy className="h-4 w-4" />} {copied ? 'Copiadas' : 'Copiar credenciales'}
        </button>
        <button type="button" onClick={onDone} className="min-h-10 rounded-xl bg-violet-600 px-4 text-sm font-bold text-white transition hover:bg-violet-500">
          Listo
        </button>
      </div>
    </div>
  );
}
