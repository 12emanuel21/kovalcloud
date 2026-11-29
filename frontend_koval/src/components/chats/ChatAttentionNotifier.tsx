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

/** product_low_stock / product_out_of_stock (stock diario por unidades) */
interface StockAlert {
  restaurantId: string;
  menuItemId: string;
  name: string;
  stockQuantity: number;
  status: 'OUT_OF_STOCK' | 'LOW_STOCK';
}
/** Una alerta de stock llegó: Gestión de Menú recarga sus cantidades */
export const STOCK_ALERT_EVENT = 'koval:stock-alert';

/**
 * Avisos discretos en todo el panel (la cocina no los recibe: van a la sala del restaurante):
 * - la IA se pausó sola en un chat (protocolo anti-tóxico o reclamo);
 * - un producto con stock diario quedó con pocas unidades o se agotó.
 */
export function ChatAttentionNotifier() {
  const { restaurantId, token, user } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const [alert, setAlert] = useState<ChatAttentionAlert | null>(null);
  const [stockAlert, setStockAlert] = useState<StockAlert | null>(null);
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
    const onStock = (data: StockAlert) => {
      if (data?.restaurantId !== restaurantId) return;
      setStockAlert(data);
      window.dispatchEvent(new CustomEvent(STOCK_ALERT_EVENT, { detail: data }));
    };
    socket.on('product_low_stock', onStock);
    socket.on('product_out_of_stock', onStock);
    return () => {
      socket.disconnect();
    };
  }, [enabled, restaurantId, token]);

  useEffect(() => {
    if (!alert) return;
    const timer = setTimeout(() => setAlert(null), TOAST_MS);
    return () => clearTimeout(timer);
  }, [alert]);

  useEffect(() => {
    if (!stockAlert) return;
    const timer = setTimeout(() => setStockAlert(null), TOAST_MS);
    return () => clearTimeout(timer);
  }, [stockAlert]);

  if (!alert && !stockAlert) return null;

  const open = () => {
    if (!alert) return;
    const phone = alert.customerPhone;
    setAlert(null);
    if (pathname === '/dashboard/chats') {
      window.dispatchEvent(new CustomEvent(OPEN_CHAT_EVENT, { detail: phone }));
    } else {
      router.push(`/dashboard/chats?chat=${encodeURIComponent(phone)}`);
    }
  };

  const soldOut = stockAlert?.status === 'OUT_OF_STOCK';

  return (
    <div className="fixed bottom-4 right-4 z-50 flex w-[calc(100%-2rem)] max-w-sm flex-col gap-2">
      {stockAlert && (
        <div
          role="status"
          aria-live="polite"
          className={`rounded-2xl border bg-slate-900/95 p-3.5 shadow-2xl shadow-black/40 backdrop-blur ${soldOut ? 'border-rose-500/40' : 'border-amber-500/40'}`}
        >
          <div className="flex items-start gap-3">
            <div className="min-w-0 flex-1">
              <p className={`text-xs font-bold ${soldOut ? 'text-rose-300' : 'text-amber-300'}`}>
                {soldOut ? '📦 Se agotó por hoy' : `⚠️ Quedan ${stockAlert.stockQuantity} ${stockAlert.stockQuantity === 1 ? 'unidad' : 'unidades'}`}
              </p>
              <p className="mt-0.5 truncate text-sm font-semibold text-white">{stockAlert.name}</p>
            </div>
            <button
              type="button"
              onClick={() => setStockAlert(null)}
              aria-label="Cerrar aviso de stock"
              className="rounded-lg p-1 text-slate-500 transition hover:bg-slate-800 hover:text-slate-200"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          {pathname !== '/dashboard/menu' && (
            <button
              type="button"
              onClick={() => {
                setStockAlert(null);
                router.push('/dashboard/menu');
              }}
              className="mt-2 inline-flex min-h-11 w-full items-center justify-center rounded-xl border border-slate-700 text-sm font-semibold text-slate-200 transition hover:bg-slate-800"
            >
              Ajustar unidades
            </button>
          )}
        </div>
      )}
      {alert && (
        <div
          role="status"
          aria-live="polite"
          className="rounded-2xl border border-amber-500/40 bg-slate-900/95 p-4 shadow-2xl shadow-black/40 backdrop-blur"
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
      )}
    </div>
  );
}
