'use client';

import React from 'react';
import { Loader2, Send } from 'lucide-react';
import { usePermission } from '@/hooks/usePermission';

const MAX_MESSAGE_LENGTH = 4096;

interface ChatComposerProps {
  draft: string;
  onDraftChange: (value: string) => void;
  sending: boolean;
  sendError: string | null;
  outsideMetaWindow: boolean;
  botPaused: boolean;
  onSend: (e?: React.FormEvent) => void;
}

/** Barra de escritura: envío manual por WhatsApp (pausa el bot de este chat). Requiere chats.reply */
export function ChatComposer({ draft, onDraftChange, sending, sendError, outsideMetaWindow, botPaused, onSend }: ChatComposerProps) {
  const canReply = usePermission('chats.reply');

  if (!canReply) {
    return (
      <p className="border-t border-slate-800 bg-slate-900 px-3 py-3 text-xs text-slate-400">
        Tu perfil puede ver este chat pero no responder.
      </p>
    );
  }

  return (
    <form onSubmit={onSend} className="space-y-2 border-t border-slate-800 bg-slate-900 px-3 py-3">
      {outsideMetaWindow && (
        <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-300">
          El cliente no escribe hace más de 24 h: Meta solo permite plantillas aprobadas y el mensaje puede ser rechazado.
        </p>
      )}
      {sendError && (
        <p role="alert" className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-[11px] text-rose-300">
          {sendError}
        </p>
      )}
      <div className="flex items-end gap-2">
        <textarea
          value={draft}
          onChange={(e) => onDraftChange(e.target.value)}
          onKeyDown={(e) => {
            // Enter envía; Shift+Enter, salto de línea
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              onSend();
            }
          }}
          rows={1}
          maxLength={MAX_MESSAGE_LENGTH}
          placeholder="Escribe un mensaje al cliente..."
          aria-label="Mensaje para el cliente"
          disabled={sending}
          className="max-h-32 min-h-[42px] flex-1 resize-none rounded-xl border border-slate-800 bg-slate-950 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 outline-none transition [field-sizing:content] focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500 disabled:opacity-60"
        />
        <button
          type="submit"
          disabled={sending || !draft.trim()}
          className="inline-flex h-[42px] shrink-0 items-center gap-1.5 rounded-xl bg-emerald-600 px-4 text-sm font-bold text-white transition hover:bg-emerald-500 disabled:opacity-50"
        >
          {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
          <span className="hidden sm:inline">Enviar</span>
        </button>
      </div>
      <p className="text-[10px] text-slate-500">
        {botPaused
          ? 'El bot no responderá en este chat mientras lo atiendas (se reactiva solo tras 12 h sin mensajes tuyos).'
          : 'Al enviar, el bot se pausa en este chat para no interrumpirte.'}
      </p>
    </form>
  );
}
