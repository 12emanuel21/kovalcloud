'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2, LogOut } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { NO_ACCESS_PATH, homePathForUser, permissionsLoaded } from '@/lib/permissions';

/** Destino de quien inició sesión pero su perfil no tiene ninguna pantalla asignada */
export default function SinAccesoPage() {
  const router = useRouter();
  const { user, isAuthenticated, isLoading, logout } = useAuth();
  const ready = permissionsLoaded(user);
  const home = user ? homePathForUser(user) : null;

  useEffect(() => {
    if (isLoading) return;
    if (!isAuthenticated) router.replace('/login');
    else if (ready && home && home !== NO_ACCESS_PATH) router.replace(home);
  }, [isLoading, isAuthenticated, ready, home, router]);

  if (isLoading || !isAuthenticated || !ready || home !== NO_ACCESS_PATH) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50 dark:bg-slate-950">
        <Loader2 className="h-6 w-6 animate-spin text-emerald-500" />
      </div>
    );
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-gray-50 p-4 dark:bg-slate-950">
      <div className="w-full max-w-sm rounded-2xl border border-gray-200 bg-white p-6 text-center shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <h1 className="text-lg font-bold text-gray-900 dark:text-white">Tu perfil no tiene pantallas asignadas</h1>
        <p className="mt-2 text-sm text-gray-500 dark:text-slate-400">
          Pide al administrador de tu restaurante que revise los permisos de tu perfil.
        </p>
        <button
          type="button"
          onClick={logout}
          className="mt-5 inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-gray-200 px-4 py-2 text-sm font-medium text-gray-700 transition-colors hover:border-rose-500/40 hover:bg-rose-500/10 hover:text-rose-600 dark:border-slate-700 dark:text-slate-300 dark:hover:text-rose-400"
        >
          <LogOut className="h-4 w-4" />
          Cerrar sesión
        </button>
      </div>
    </main>
  );
}
