'use client';

import { useState } from 'react';
import { Check, Copy, Eye, EyeOff, Wand2 } from 'lucide-react';
import { generatePassword, isValidPassword, PASSWORD_MAX, PASSWORD_MIN } from '@/lib/admin/password';
import { inputClass } from './types';

interface Props {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  /** Bloquea edición y generación (clave ya guardada) */
  readOnly?: boolean;
  /** Fuerza la clave visible (p. ej. tras guardar) */
  forceShow?: boolean;
  /** Texto extra tras la ayuda de longitud */
  hint?: string;
  /** Se invoca si el portapapeles falla */
  onCopyError?: (message: string) => void;
}

const iconBtn = 'inline-flex min-h-10 min-w-10 items-center justify-center gap-1.5 rounded-xl border border-zinc-700 px-3 text-xs font-semibold text-zinc-300 hover:border-violet-500/50 hover:text-white disabled:opacity-40';

/** Campo de clave con mostrar/ocultar, Generar y Copiar; valida 8-72 caracteres */
export default function PasswordField({ id, label, value, onChange, readOnly = false, forceShow = false, hint, onCopyError }: Props) {
  const [show, setShow] = useState(false);
  const [copied, setCopied] = useState(false);
  const visible = show || forceShow;
  const valid = isValidPassword(value);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      onCopyError?.('No se pudo copiar automáticamente: selecciónala y cópiala a mano.');
    }
  };

  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-xs font-semibold text-zinc-300">{label}</label>
      <div className="flex gap-2">
        <div className="relative min-w-0 flex-1">
          <input
            id={id}
            type={visible ? 'text' : 'password'}
            minLength={PASSWORD_MIN}
            maxLength={PASSWORD_MAX}
            autoComplete="new-password"
            readOnly={readOnly}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            className={`${inputClass} pr-11 font-mono`}
          />
          <button
            type="button"
            onClick={() => setShow((v) => !v)}
            aria-label={visible ? 'Ocultar clave' : 'Mostrar clave'}
            className="absolute inset-y-0 right-0 flex w-10 items-center justify-center text-zinc-500 hover:text-zinc-300"
          >
            {visible ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </button>
        </div>
        <button type="button" onClick={() => { onChange(generatePassword()); setShow(true); setCopied(false); }} disabled={readOnly} className={iconBtn}>
          <Wand2 className="h-4 w-4" /> Generar
        </button>
        <button type="button" onClick={copy} disabled={!value} className={iconBtn} aria-label="Copiar clave">
          {copied ? <Check className="h-4 w-4 text-emerald-400" /> : <Copy className="h-4 w-4" />}
          <span className="hidden sm:inline">{copied ? 'Copiada' : 'Copiar'}</span>
        </button>
      </div>
      <p className="mt-1.5 text-[11px] text-zinc-500">
        {value && !valid ? 'Debe tener entre 8 y 72 caracteres.' : 'Entre 8 y 72 caracteres.'}{hint ? ` ${hint}` : ''}
      </p>
    </div>
  );
}
