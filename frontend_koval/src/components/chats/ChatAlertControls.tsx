'use client';

import { useEffect, useState } from 'react';
import { Bell, BellOff, Volume2, VolumeX } from 'lucide-react';
import { setBrowserNotify, setChatSoundMuted, useChatNotifications } from '@/lib/chat-notifications';

type PermissionState = NotificationPermission | 'unsupported';

const buttonClass =
  'flex h-9 w-9 items-center justify-center rounded-lg border border-gray-200 text-gray-600 transition-colors hover:bg-gray-100 hover:text-gray-900 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white';

/**
 * Barra superior: silenciar / activar el sonido de los chats (guardado en este navegador) y, a
 * pedido, las notificaciones del navegador cuando la pestaña está en segundo plano. El permiso solo
 * se pide al tocar el botón, nunca al cargar el panel.
 */
export function ChatAlertControls() {
  const { soundMuted, browserNotify } = useChatNotifications();
  const [permission, setPermission] = useState<PermissionState>('unsupported');

  useEffect(() => {
    // Solo en el navegador: el servidor no conoce la API de notificaciones
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setPermission('Notification' in window ? Notification.permission : 'unsupported');
  }, []);

  const notifyOn = browserNotify && permission === 'granted';

  const toggleNotify = async () => {
    if (permission === 'unsupported') return;
    if (notifyOn) {
      setBrowserNotify(false);
      return;
    }
    let result: NotificationPermission = Notification.permission;
    if (result === 'default') {
      try {
        result = await Notification.requestPermission();
      } catch {
        result = Notification.permission;
      }
    }
    setPermission(result);
    setBrowserNotify(result === 'granted');
  };

  const notifyTitle =
    permission === 'denied'
      ? 'Notificaciones bloqueadas en este navegador (actívalas en la configuración del sitio)'
      : notifyOn
        ? 'Desactivar notificaciones del navegador para chats'
        : 'Avisarme con una notificación del navegador cuando un cliente escriba y esté en otra pestaña';

  return (
    <div className="flex items-center gap-1.5">
      <button
        type="button"
        onClick={() => setChatSoundMuted(!soundMuted)}
        className={buttonClass}
        aria-pressed={!soundMuted}
        aria-label={soundMuted ? 'Activar sonido de chats' : 'Silenciar sonido de chats'}
        title={soundMuted ? 'Activar sonido de chats' : 'Silenciar sonido de chats'}
      >
        {soundMuted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
      </button>
      {permission !== 'unsupported' && (
        <button
          type="button"
          onClick={toggleNotify}
          disabled={permission === 'denied'}
          className={`${buttonClass} disabled:cursor-not-allowed disabled:opacity-50 ${notifyOn ? 'text-emerald-600 dark:text-emerald-400' : ''}`}
          aria-pressed={notifyOn}
          aria-label={notifyTitle}
          title={notifyTitle}
        >
          {notifyOn ? <Bell className="h-4 w-4" /> : <BellOff className="h-4 w-4" />}
        </button>
      )}
    </div>
  );
}
