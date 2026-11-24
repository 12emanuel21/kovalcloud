'use client';

import React, { useEffect, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { io } from 'socket.io-client';
import { X } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { formatCustomerPhone } from '@/lib/customer-phone';
import {
  ATTENTION_BADGE,
  CHAT_ATTENTION_EVENT,
  OPEN_CHAT_EVENT,
  socketUrl,
  type ChatAttentionAlert,
} from '@/lib/chat-attention';

/** El aviso se cierra solo; la conversación sigue destacada en el Inbox hasta que alguien la atienda */
const TOAST_MS = 15_000;

/**
 * Aviso discreto en todo el panel cuando la IA se pausa sola en un chat (protocolo anti-tóxico o
 * reclamo). La cocina no lo recibe (el backend lo emite solo a la sala del restaurante).
 */
export function ChatAttentionNotifier() {
  const { restaurantId, token, user } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const [alert, setAlert] = useState<ChatAttentionAlert | null>(null);
  const enabled = Boolean(restaurantId && token) && user?.role !== 'KITCHEN';

  useEffect(() => {
    if (!enabled) return;
    const socket = io(socketUrl(), { path: '/socket.io/', transports: ['websocket', 'polling'], auth: { token } });
    socket.on('connect', () => socket.emit('join_restaurant', { restaurantId }));
    socket.on('chat_attention_required', (data: ChatAttentionAlert) => {
      if (data?.restaurantId !== restaurantId) return;
      setAlert(data);
      window.dispatchEvent(new CustomEvent(CHAT_ATTENTION_EVENT, { detail: data }));
    });
    return () => {
      socket.disconnect();
    };
  }, [enabled, restaurantId, token]);

  useEffect(() => {
    if (!alert) return;
    const timer = setTimeout(() => setAlert(null), TOAST_MS);
    return () => clearTimeout(timer);
  }, [alert]);

  if (!alert) return null;

  const open = () => {
    const phone = alert.customerPhone;
    setAlert(null);
    if (pathname === '/dashboard/chats') {
      window.dispatchEvent(new CustomEvent(OPEN_CHAT_EVENT, { detail: phone }));
    } else {
      router.push(`/dashboard/chats?chat=${encodeURIComponent(phone)}`);
    }
  };

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-4 right-4 z-50 w-[calc(100%-2rem)] max-w-sm rounded-2xl border border-amber-500/40 bg-slate-900/95 p-4 shadow-2xl shadow-black/40 backdrop-blur"
    >
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-xs font-bold text-amber-300">{ATTENTION_BADGE}</p>
          <p className="mt-1 truncate text-sm font-semibold text-white">{formatCustomerPhone(alert.customerPhone)}</p>
          <p className="text-xs text-slate-400">{alert.reason}</p>
        </div>
        <button
          type="button"
          onClick={() => setAlert(null)}
          aria-label="Cerrar aviso"
          className="rounded-lg p-1 text-slate-500 transition hover:bg-slate-800 hover:text-slate-200"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
      <button
        type="button"
        onClick={open}
        className="mt-3 inline-flex min-h-11 w-full items-center justify-center rounded-xl border border-amber-500/40 bg-amber-500/10 text-sm font-bold text-amber-200 transition hover:bg-amber-500/20"
      >
        Abrir chat
      </button>
    </div>
  );
}
