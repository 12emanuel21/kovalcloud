'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2 } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { hasPermission, homePathForUser, permissionsLoaded } from '@/lib/permissions';

/** El monitor KDS exige kds.view; sin él redirige a la pantalla de inicio del usuario (UX: el backend valida) */
export function KitchenGuard({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const { user, isAuthenticated, isLoading } = useAuth();
  const ready = permissionsLoaded(user);
  const allowed = hasPermission(user, 'kds.view');

  useEffect(() => {
    if (isLoading) return;
    if (!isAuthenticated) router.replace('/login');
    else if (ready && !allowed) router.replace(homePathForUser(user));
  }, [isLoading, isAuthenticated, ready, allowed, user, router]);

  if (isLoading || !isAuthenticated || !ready || !allowed) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50 dark:bg-slate-950">
        <Loader2 className="h-6 w-6 animate-spin text-emerald-500" />
      </div>
    );
  }
  return <>{children}</>;
}
