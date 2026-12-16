'use client';

import { useSyncExternalStore } from 'react';

/**
 * Mensajes entrantes de WhatsApp en el panel (caja / Inbox). El backend emite
 * "whatsapp:incoming_message" SOLO a la sala del restaurante (la cocina no lo recibe); el notificador
 * global del dashboard lleva aquí los no leídos por conversación, que alimentan el badge del menú,
 * el título de la pestaña y la marca de cada chat en el Inbox.
 */
export const INCOMING_MESSAGE_EVENT = 'whatsapp:incoming_message';
/** Evento del navegador: llegó un mensaje (el Inbox recarga la bandeja y el chat abierto) */
export const CHAT_INCOMING_EVENT = 'koval:chat-incoming';

export interface IncomingMessageAlert {
  restaurantId: string;
  conversationId: string;
  phone: string;
  customerName: string | null;
  preview: string;
  timestamp: string;
  requiresHumanAttention: boolean;
}

/** Ventana por contacto: varios mensajes seguidos dan un solo toast / sonido / notificación */
export const CONTACT_ALERT_THROTTLE_MS = 5_000;

const SOUND_MUTED_KEY = 'koval_chat_sound_muted';
const BROWSER_NOTIFY_KEY = 'koval_chat_browser_notify';
const unreadKey = (restaurantId: string) => `koval_chat_unread_${restaurantId}`;

type UnreadMap = Record<string, number>;

interface State {
  restaurantId: string | null;
  unread: UnreadMap;
  /** Chat abierto ahora mismo en el Inbox (sus mensajes no cuentan como no leídos) */
  activeConversation: string | null;
  soundMuted: boolean;
  browserNotify: boolean;
}

let state: State = { restaurantId: null, unread: {}, activeConversation: null, soundMuted: false, browserNotify: false };
let prefsLoaded = false;
const listeners = new Set<() => void>();

function setState(patch: Partial<State>) {
  state = { ...state, ...patch };
  listeners.forEach((listener) => listener());
}

function readStorage(storage: 'local' | 'session', key: string): string | null {
  try {
    return (storage === 'local' ? window.localStorage : window.sessionStorage).getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(storage: 'local' | 'session', key: string, value: string | null) {
  try {
    const target = storage === 'local' ? window.localStorage : window.sessionStorage;
    if (value === null) target.removeItem(key);
    else target.setItem(key, value);
  } catch {
    // Modo privado o almacenamiento lleno: la preferencia dura solo esta sesión
  }
}

function ensurePrefs() {
  if (prefsLoaded || typeof window === 'undefined') return;
  prefsLoaded = true;
  state = {
    ...state,
    soundMuted: readStorage('local', SOUND_MUTED_KEY) === '1',
    browserNotify: readStorage('local', BROWSER_NOTIFY_KEY) === '1',
  };
}

function persistUnread() {
  if (state.restaurantId) writeStorage('session', unreadKey(state.restaurantId), JSON.stringify(state.unread));
}

/**
 * Restaurante del panel (el del usuario o el operado en Modo Dios): cada uno lleva sus propios no
 * leídos, guardados en la pestaña para sobrevivir a una recarga.
 */
export function setChatRestaurant(restaurantId: string | null) {
  ensurePrefs();
  if (state.restaurantId === restaurantId) return;
  let unread: UnreadMap = {};
  if (restaurantId) {
    try {
      const parsed = JSON.parse(readStorage('session', unreadKey(restaurantId)) ?? '{}');
      if (parsed && typeof parsed === 'object') {
        unread = Object.fromEntries(
          Object.entries(parsed).filter((entry): entry is [string, number] => typeof entry[1] === 'number' && entry[1] > 0),
        );
      }
    } catch {
      unread = {};
    }
  }
  setState({ restaurantId, unread, activeConversation: null });
}

/** Suma un no leído, salvo que ese chat esté abierto y a la vista. Devuelve si quedó como no leído */
export function registerIncoming(phone: string): boolean {
  if (state.activeConversation === phone && typeof document !== 'undefined' && !document.hidden) return false;
  setState({ unread: { ...state.unread, [phone]: (state.unread[phone] ?? 0) + 1 } });
  persistUnread();
  return true;
}

export function markConversationRead(phone: string) {
  if (!state.unread[phone]) return;
  const unread = { ...state.unread };
  delete unread[phone];
  setState({ unread });
  persistUnread();
}

/** El Inbox avisa qué chat tiene abierto (null al cerrarlo o salir); abrirlo lo marca como leído */
export function setActiveConversation(phone: string | null) {
  if (state.activeConversation === phone) return;
  setState({ activeConversation: phone });
  if (phone) markConversationRead(phone);
}

export function setChatSoundMuted(muted: boolean) {
  ensurePrefs();
  writeStorage('local', SOUND_MUTED_KEY, muted ? '1' : null);
  setState({ soundMuted: muted });
}

export function setBrowserNotify(enabled: boolean) {
  ensurePrefs();
  writeStorage('local', BROWSER_NOTIFY_KEY, enabled ? '1' : null);
  setState({ browserNotify: enabled });
}

export function getChatNotificationState(): State {
  ensurePrefs();
  return state;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const SERVER_STATE: State = { restaurantId: null, unread: {}, activeConversation: null, soundMuted: false, browserNotify: false };

export function useChatNotifications(): State {
  return useSyncExternalStore(subscribe, getChatNotificationState, () => SERVER_STATE);
}

export const totalUnread = (unread: UnreadMap) => Object.values(unread).reduce((sum, n) => sum + n, 0);

/** "(2) KobePOS | ..." -> "KobePOS | ..." */
export const stripUnreadPrefix = (title: string) => title.replace(/^\(\d+\+?\)\s+/, '');

export const withUnreadPrefix = (title: string, count: number) => {
  const base = stripUnreadPrefix(title);
  return count > 0 ? `(${count > 99 ? '99+' : count}) ${base}` : base;
};

export const contactLabel = (alert: Pick<IncomingMessageAlert, 'customerName'>, formattedPhone: string) =>
  alert.customerName?.trim() || formattedPhone;
