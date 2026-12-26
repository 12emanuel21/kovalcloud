'use client';

import React, { useState } from 'react';
import { Check, Loader2 } from 'lucide-react';
import type { Lead } from './leads-constants';

/** Notas internas del interesado: el botón de guardar aparece solo si hay cambios */
export default function NotesEditor({ lead, saving, onSave }: { lead: Lead; saving: boolean; onSave: (notes: string) => Promise<boolean> }) {
  const [draft, setDraft] = useState(lead.notes ?? '');
  const dirty = draft.trim() !== (lead.notes ?? '').trim();
  return (
    <div className="flex items-start gap-1.5">
      <textarea
        aria-label={`Notas de ${lead.restaurantName}`}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        maxLength={2000}
        rows={2}
        placeholder="Notas internas…"
        className="min-h-10 w-full resize-y rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-xs text-white placeholder:text-zinc-500 outline-none focus:border-violet-500"
      />
      {dirty && (
        <button
          type="button"
          onClick={() => onSave(draft)}
          disabled={saving}
          aria-label="Guardar notas"
          title="Guardar notas"
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-violet-600 text-white transition hover:bg-violet-500 disabled:opacity-50"
        >
          {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
        </button>
      )}
    </div>
  );
}
