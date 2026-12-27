'use client';

import React, { useEffect } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { Building2, Cpu, Inbox, KeyRound, LifeBuoy, Loader2, LogOut, ShieldCheck, Radar, Users } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { SudoProvider } from '@/context/SudoContext';
import { homePathForRole } from '@/lib/roles';
import { ThemeProvider } from '@/components/theme/ThemeProvider';

const ADMIN_TABS = [
  { label: 'Centro de Mando', href: '/admin', icon: Radar },
  { label: 'Restaurantes', href: '/admin/restaurants', icon: Building2 },
  { label: 'Usuarios', href: '/admin/users', icon: Users },
  { label: 'Roles y Permisos', href: '/admin/roles', icon: KeyRound },
  { label: 'Soporte Global', href: '/admin/tickets', icon: LifeBuoy },
  { label: 'Interesados', href: '/admin/leads', icon: Inbox },
  { label: 'Consumo IA y Costos', href: '/admin/ai-usage', icon: Cpu },
];

const isTabActive = (pathname: string, href: string) =>
  href === '/admin' ? pathname === '/admin' : pathname === href || pathname.startsWith(`${href}/`);

/**
 * Zona global de plataforma: solo SUPERADMIN. Layout propio, sin el sidebar de restaurante.
 * Tema claro fijo (forcedTheme): no escribe la preferencia guardada, así el dashboard conserva la suya.
 * .koval-dashboard activa el modo claro de globals.css.
 */
export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <ThemeProvider forcedTheme="light">
      <div className="koval-dashboard">
        <AdminShell>{children}</AdminShell>
      </div>
    </ThemeProvider>
  );
}

function AdminShell({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, isLoading, syncAuth, user, logout } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const isSuperAdmin = user?.role === 'SUPERADMIN';

  // Protección de UX: el backend ya restringe a SUPERADMIN los endpoints globales
  useEffect(() => {
    if (isLoading) return;
    if (!isAuthenticated) {
      const synced = syncAuth ? syncAuth() : false;
      if (!synced) router.replace('/login');
    } else if (!isSuperAdmin) {
      router.replace(homePathForRole(user?.role));
    }
  }, [isAuthenticated, isLoading, isSuperAdmin, router, syncAuth, user?.role]);

  if (isLoading || !isAuthenticated || !isSuperAdmin) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50 dark:bg-[#0f172a]">
        <div className="flex flex-col items-center gap-3">
          <Loader2 className="h-6 w-6 animate-spin text-violet-400" />
          <p className="text-xs font-semibold text-gray-500 dark:text-slate-400">Verificando permisos...</p>
        </div>
      </div>
    );
  }

  return (
    // Sudo Mode: editar al dueño de un restaurante pide el código 2FA si el SUPERADMIN lo tiene activo
    <SudoProvider>
      <div className="min-h-screen bg-gray-50 text-gray-900 antialiased dark:bg-[#0f172a] dark:text-slate-100">
        <header className="border-b border-gray-200 bg-white dark:border-slate-800 dark:bg-[#0f172a]">
          <div className="mx-auto flex h-16 max-w-[1440px] items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
            <div className="flex min-w-0 items-center gap-2.5">
              <Link href="/admin" className="flex items-center gap-2.5">
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-violet-500 text-sm font-black text-white">K</span>
                <span className="text-lg font-black tracking-tight text-gray-900 dark:text-white">
                  Kobe<span className="text-violet-400">POS</span>
                </span>
              </Link>
              {/* Insignia siempre visible: deja claro que es la zona de plataforma, no la de un restaurante */}
              <span className="inline-flex items-center gap-1 rounded-full border border-violet-500/30 bg-violet-500/10 px-2 py-0.5 text-[11px] font-semibold text-violet-300">
                <ShieldCheck className="h-3.5 w-3.5" aria-hidden />
                SuperAdmin
              </span>
            </div>

            <div className="flex shrink-0 items-center gap-3">
              <span className="hidden max-w-[240px] truncate text-sm text-gray-500 sm:block dark:text-slate-400" title={user?.email}>
                {user?.email}
              </span>
              <button
                type="button"
                onClick={logout}
                aria-label="Cerrar sesión"
                className="flex min-h-10 items-center gap-2 rounded-lg border border-gray-200 px-3 text-xs font-medium text-gray-700 transition-colors hover:border-rose-500/40 hover:bg-rose-500/10 hover:text-rose-600 dark:border-slate-700 dark:text-slate-300 dark:hover:text-rose-400"
              >
                <LogOut className="h-4 w-4" />
                <span className="hidden sm:inline">Cerrar Sesión</span>
              </button>
            </div>
          </div>

          <nav aria-label="Secciones del panel" className="mx-auto flex max-w-[1440px] gap-1 overflow-x-auto px-4 sm:px-6 lg:px-8">
            {ADMIN_TABS.map(({ label, href, icon: Icon }) => {
              const active = isTabActive(pathname, href);
              return (
                <Link
                  key={href}
                  href={href}
                  aria-current={active ? 'page' : undefined}
                  className={`flex min-h-11 items-center gap-2 whitespace-nowrap border-b-2 px-3 text-sm font-semibold transition-colors ${
                    active
                      ? 'border-violet-500 text-gray-900 dark:text-white'
                      : 'border-transparent text-gray-500 hover:border-gray-300 hover:text-gray-800 dark:text-slate-400 dark:hover:border-slate-600 dark:hover:text-slate-200'
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  {label}
                </Link>
              );
            })}
          </nav>
        </header>

        <main className="mx-auto max-w-[1440px] px-4 py-8 sm:px-6 lg:px-8">{children}</main>
      </div>
    </SudoProvider>
  );
}
