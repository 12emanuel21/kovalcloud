'use client';

import React, { useEffect, useState } from 'react';
import { useAuth } from '@/context/AuthContext';
import { usePathname, useRouter } from 'next/navigation';
import { canAccessPath, homePathForUser, permissionsLoaded } from '@/lib/permissions';
import { Loader2 } from 'lucide-react';
import Sidebar from '@/components/layout/Sidebar';
import TopBar from '@/components/layout/TopBar';
import { SudoProvider } from '@/context/SudoContext';
import { ThemeProvider } from '@/components/theme/ThemeProvider';
import { ChatAttentionNotifier } from '@/components/chats/ChatAttentionNotifier';

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  // Tema claro/oscuro del panel; .koval-dashboard delimita el modo claro de globals.css
  return (
    <ThemeProvider>
      <div className="koval-dashboard">
        <DashboardShell>{children}</DashboardShell>
      </div>
    </ThemeProvider>
  );
}

function DashboardShell({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, isLoading, syncAuth, user, isImpersonating } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);

  // RBAC de rutas por permisos del perfil; SUPERADMIN solo en Modo Dios.
  // Sesión antigua sin permisos: se espera al refresco del perfil (no se muestra nada restringido).
  const permsReady = !user || permissionsLoaded(user);
  const allowedHere = !user || (permsReady && canAccessPath(user, pathname, isImpersonating));

  useEffect(() => {
    if (!isLoading) {
      if (!isAuthenticated) {
        const synced = syncAuth ? syncAuth() : false;
        if (!synced) {
          router.push('/login');
        }
      } else if (permsReady && !allowedHere) {
        router.replace(homePathForUser(user));
      }
    }
  }, [isAuthenticated, isLoading, router, syncAuth, allowedHere, permsReady, user]);

  const hasLocalSession = typeof window !== 'undefined' && Boolean(localStorage.getItem('koval_token'));

  // Pantalla de carga mientras se verifica la sesión, se sincroniza desde localStorage o se redirige por permisos
  if (isLoading || (!isAuthenticated && hasLocalSession) || (isAuthenticated && (!permsReady || !allowedHere))) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-gray-50 p-4 dark:bg-slate-950">
        <div className="flex flex-col items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-2xl border border-emerald-500/30 bg-emerald-500/20">
            <Loader2 className="h-5 w-5 animate-spin text-emerald-400" />
          </div>
          <p className="text-xs font-semibold text-gray-500 dark:text-slate-400">Verificando credenciales...</p>
        </div>
      </div>
    );
  }

  // Si no está autenticado y no hay token en localStorage, no renderizar el contenido mientras redirige
  if (!isAuthenticated) {
    return null;
  }

  return (
    // Sudo Mode: modal de código 2FA para guardar configuraciones sensibles
    <SudoProvider>
    <div className="flex h-screen bg-gray-50 text-gray-900 antialiased selection:bg-emerald-500 selection:text-white dark:bg-[#0f172a] dark:text-slate-100">
      <Sidebar mobileOpen={mobileSidebarOpen} onClose={() => setMobileSidebarOpen(false)} />
      {/* Aviso discreto cuando la IA se pausa sola en un chat (cliente conflictivo o reclamo) */}
      <ChatAttentionNotifier />

      <div className="flex flex-1 flex-col overflow-hidden">
        <TopBar onMenuClick={() => setMobileSidebarOpen(true)} />
        {/* relative: los elementos absolutos (ej. sr-only) quedan dentro del scroll de main; sin esto
            escapan al documento, lo alargan y debajo del panel asoma el fondo del body */}
        <main className="relative flex-1 overflow-y-auto p-4 sm:p-6">
          <div className="mx-auto w-full max-w-7xl">{children}</div>
        </main>
      </div>
    </div>
    </SudoProvider>
  );
}
