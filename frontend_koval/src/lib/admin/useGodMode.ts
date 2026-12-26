'use client';

import { useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/context/AuthContext';

/** Modo Dios: operar el dashboard de un restaurante con la sesión del SUPERADMIN (por defecto en /dashboard) */
export function useGodMode() {
  const { enterAsOwner } = useAuth();
  const router = useRouter();
  return useCallback(
    (restaurant: { id: string; name: string; slug: string }, path = '/dashboard') => {
      enterAsOwner(restaurant);
      router.push(path);
    },
    [enterAsOwner, router],
  );
}
