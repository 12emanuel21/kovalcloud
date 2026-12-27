'use client';

import { hasPermission } from '@/lib/permissions';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { io } from 'socket.io-client';
import { MessageCircle, X } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { formatCustomerPhone } from '@/lib/customer-phone';
import {
  ATTENTION_BADGE,
  CHAT_ATTENTION_EVENT,
  OPEN_CHAT_EVENT,
  socketUrl,
  type ChatAttentionAlert,
} from '@/lib/chat-attention';
import {
  CHAT_INCOMING_EVENT,
  CONTACT_ALERT_THROTTLE_MS,
  INCOMING_MESSAGE_EVENT,
  contactLabel,
  getChatNotificationState,
  registerIncoming,
  setChatRestaurant,
  totalUnread,
  useChatNotifications,
  withUnreadPrefix,
  stripUnreadPrefix,
  type IncomingMessageAlert,
} from '@/lib/chat-notifications';
import { installChatAudioUnlock, playChatMessageSound } from '@/utils/chat-audio';

/** El aviso se cierra solo; la conversación sigue destacada en el Inbox hasta que alguien la atienda */
const TOAST_MS = 15_000;
/** Toast de mensaje nuevo: discreto y breve (el badge y el título siguen marcando el no leído) */
const MESSAGE_TOAST_MS = 8_000;
/** Como máximo estos toasts de mensajes a la vez (uno por contacto) */
const MAX_MESSAGE_TOASTS = 3;

interface MessageToast {
  phone: string;
  name: string | null;
  preview: string;
  /** Mensajes agrupados en este toast */
  count: number;
  requiresHumanAttention: boolean;
}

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
 * Avisos discretos en todo el panel (la cocina no los recibe: van a la sala del restaurante, y este
 * componente no se monta para el rol KITCHEN):
 * - un cliente escribió por WhatsApp (toast agrupado por contacto, sonido, no leídos y título);
 * - la IA se pausó sola en un chat (protocolo anti-tóxico o reclamo);
 * - un producto con stock diario quedó con pocas unidades o se agotó.
 */
export function ChatAttentionNotifier() {
  const { restaurantId, token, user } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const [alert, setAlert] = useState<ChatAttentionAlert | null>(null);
  const [stockAlert, setStockAlert] = useState<StockAlert | null>(null);
  const [messageToasts, setMessageToasts] = useState<MessageToast[]>([]);
  const enabled = Boolean(restaurantId && token) && hasPermission(user, 'chats.view');
  const { unread } = useChatNotifications();
  const unreadCount = enabled ? totalUnread(unread) : 0;

  // Rutas y navegación vigentes dentro de los callbacks del socket y de las notificaciones nativas
  const pathnameRef = useRef(pathname);
  const routerRef = useRef(router);
  useEffect(() => {
    pathnameRef.current = pathname;
    routerRef.current = router;
  }, [pathname, router]);

  /** Último sonido / notificación por contacto: 4 mensajes seguidos suenan una sola vez */
  const lastAlertRef = useRef<Map<string, number>>(new Map());
  const toastTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());

  const dismissMessageToast = useCallback((phone: string) => {
    const timer = toastTimersRef.current.get(phone);
    if (timer) clearTimeout(timer);
    toastTimersRef.current.delete(phone);
    setMessageToasts((prev) => prev.filter((t) => t.phone !== phone));
  }, []);

  const openChat = useCallback((phone: string) => {
    if (pathnameRef.current === '/dashboard/chats') {
      window.dispatchEvent(new CustomEvent(OPEN_CHAT_EVENT, { detail: phone }));
    } else {
      routerRef.current.push(`/dashboard/chats?chat=${encodeURIComponent(phone)}`);
    }
  }, []);

  // No leídos por restaurante (Modo Dios cambia de local) y desbloqueo del audio al primer clic
  useEffect(() => {
    if (!enabled) return;
    setChatRestaurant(restaurantId);
    installChatAudioUnlock();
  }, [enabled, restaurantId]);

  // Título de la pestaña: "(2) KobePOS | ..." mientras haya mensajes sin leer
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const apply = () => {
      const next = withUnreadPrefix(document.title, unreadCount);
      if (document.title !== next) document.title = next;
    };
    apply();
    // Si Next.js reescribe el <title> al navegar, se vuelve a poner el contador
    const titleEl = document.querySelector('title');
    const observer = titleEl ? new MutationObserver(apply) : null;
    if (titleEl) observer?.observe(titleEl, { childList: true, characterData: true, subtree: true });
    return () => {
      observer?.disconnect();
      document.title = stripUnreadPrefix(document.title);
    };
  }, [unreadCount, pathname]);

  useEffect(() => {
    const timers = toastTimersRef.current;
    return () => timers.forEach((timer) => clearTimeout(timer));
  }, []);

  useEffect(() => {
    if (!enabled) return;
    const socket = io(socketUrl(), { path: '/socket.io/', transports: ['websocket', 'polling'], auth: { token } });
    socket.on('connect', () => socket.emit('join_restaurant', { restaurantId }));
    socket.on(INCOMING_MESSAGE_EVENT, (data: IncomingMessageAlert) => {
      if (!data?.phone || data.restaurantId !== restaurantId) return;
      // El Inbox recarga la bandeja y, si es el chat abierto, sus mensajes
      window.dispatchEvent(new CustomEvent(CHAT_INCOMING_EVENT, { detail: data }));
      // Chat abierto y a la vista: ya lo está leyendo, sin aviso
      if (!registerIncoming(data.phone)) return;

      // Toast agrupado por contacto: un cliente que manda 4 mensajes seguidos deja un solo toast
      setMessageToasts((prev) => {
        const existing = prev.find((t) => t.phone === data.phone);
        const toast: MessageToast = {
          phone: data.phone,
          name: data.customerName ?? existing?.name ?? null,
          preview: data.preview,
          count: (existing?.count ?? 0) + 1,
          requiresHumanAttention: data.requiresHumanAttention || Boolean(existing?.requiresHumanAttention),
        };
        const others = prev.filter((t) => t.phone !== data.phone);
        return [...others, toast].slice(-MAX_MESSAGE_TOASTS);
      });
      const timers = toastTimersRef.current;
      const previousTimer = timers.get(data.phone);
      if (previousTimer) clearTimeout(previousTimer);
      timers.set(
        data.phone,
        setTimeout(() => {
          timers.delete(data.phone);
          setMessageToasts((prev) => prev.filter((t) => t.phone !== data.phone));
        }, MESSAGE_TOAST_MS),
      );

      // Sonido y notificación nativa: una vez por contacto cada CONTACT_ALERT_THROTTLE_MS
      const now = Date.now();
      const last = lastAlertRef.current.get(data.phone) ?? 0;
      if (now - last < CONTACT_ALERT_THROTTLE_MS) return;
      lastAlertRef.current.set(data.phone, now);
      const prefs = getChatNotificationState();
      if (!prefs.soundMuted) playChatMessageSound();
      if (prefs.browserNotify && document.hidden && 'Notification' in window && Notification.permission === 'granted') {
        try {
          const notification = new Notification(contactLabel(data, formatCustomerPhone(data.phone)), {
            body: data.preview || 'Nuevo mensaje de WhatsApp',
            tag: `koval-chat-${data.phone}`,
            silent: true,
          });
          notification.onclick = () => {
            window.focus();
            openChat(data.phone);
            notification.close();
          };
        } catch {
          // Algunos navegadores móviles solo permiten notificaciones desde un Service Worker
        }
      }
    });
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
  }, [enabled, restaurantId, token, openChat]);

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

  if (!enabled || (!alert && !stockAlert && messageToasts.length === 0)) return null;

  const open = () => {
    if (!alert) return;
    const phone = alert.customerPhone;
    setAlert(null);
    openChat(phone);
  };

  const soldOut = stockAlert?.status === 'OUT_OF_STOCK';

  return (
    <div className="fixed bottom-4 right-4 z-50 flex w-[calc(100%-2rem)] max-w-sm flex-col gap-2">
      {messageToasts.map((toast) => (
        <div
          key={toast.phone}
          role="status"
          aria-live="polite"
          className="rounded-2xl border border-emerald-500/30 bg-slate-900/95 p-3.5 shadow-2xl shadow-black/40 backdrop-blur"
        >
          <div className="flex items-start gap-3">
            <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-300">
              <MessageCircle className="h-4 w-4" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="flex items-center gap-1.5 text-xs font-bold text-emerald-300">
                <span>{toast.count > 1 ? `${toast.count} mensajes nuevos` : 'Nuevo mensaje'}</span>
                {toast.requiresHumanAttention && (
                  <span className="rounded-full border border-amber-500/40 bg-amber-500/10 px-1.5 py-px text-[9px] font-bold uppercase tracking-wide text-amber-300">
                    Te espera
                  </span>
                )}
              </p>
              <p className="truncate text-sm font-semibold text-white">{contactLabel({ customerName: toast.name }, formatCustomerPhone(toast.phone))}</p>
              {toast.preview && <p className="line-clamp-2 text-xs text-slate-400">{toast.preview}</p>}
            </div>
            <button
              type="button"
              onClick={() => dismissMessageToast(toast.phone)}
              aria-label="Cerrar aviso de mensaje"
              className="rounded-lg p-1 text-slate-500 transition hover:bg-slate-800 hover:text-slate-200"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <button
            type="button"
            onClick={() => {
              dismissMessageToast(toast.phone);
              openChat(toast.phone);
            }}
            className="mt-2 inline-flex min-h-10 w-full items-center justify-center rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-sm font-semibold text-emerald-200 transition hover:bg-emerald-500/20"
          >
            Ir al chat
          </button>
        </div>
      ))}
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
