'use client';

import { useEffect, useState } from 'react';
import { useAuth } from '@/context/AuthContext';

/** Módulos que el SuperAdmin enciende o apaga por restaurante (deben coincidir con backend_koval/src/plans/plan-features.ts) */
export const FEATURES = ['multiBranch', 'stockTracking', 'reservations', 'promotions', 'satisfactionSurvey', 'pdfTickets', 'analytics'] as const;
export type Feature = (typeof FEATURES)[number];
export type FeatureMap = Record<Feature, boolean>;
export type PlanTier = 'PLUS' | 'PRO' | 'CUSTOM';

export const FEATURE_LABELS: Record<Feature, string> = {
  multiBranch: 'Multisede',
  stockTracking: 'Stock diario',
  reservations: 'Reservas de mesa',
  promotions: 'Promociones',
  satisfactionSurvey: 'Encuesta de satisfacción',
  pdfTickets: 'Comandas y comprobantes PDF',
  analytics: 'Analítica de ventas',
};

export const FEATURE_HINTS: Record<Feature, string> = {
  multiBranch: 'Varias sedes: el cliente elige a cuál envía su pedido',
  stockTracking: 'Unidades por día y agotados automáticos (apagarlo deja los productos sin control de unidades)',
  reservations: 'Mesas, reservas por WhatsApp y formulario web con platos por puesto',
  promotions: 'Mensajes gancho del bot al saludar, por categoría o antes de confirmar',
  satisfactionSurvey: 'Encuesta disparada por el domiciliario y estrellas en el Dashboard',
  pdfTickets: 'Comanda térmica y comprobante PDF de cada pedido',
  analytics: 'Ticket promedio, promedios diarios y más / menos vendidos',
};

export const ALL_FEATURES_ON: FeatureMap = Object.fromEntries(FEATURES.map((feature) => [feature, true])) as FeatureMap;

/** Mezcla segura: lo que no venga (o no sea booleano) queda habilitado; nunca se oculta nada por un dato raro */
export function normalizeFeatures(value: unknown): FeatureMap {
  const map = { ...ALL_FEATURES_ON };
  if (value && typeof value === 'object') {
    for (const feature of FEATURES) {
      const flag = (value as Record<string, unknown>)[feature];
      if (typeof flag === 'boolean') map[feature] = flag;
    }
  }
  return map;
}

/** Módulos por restaurante ya consultados (evita pedirlos en cada pantalla del panel) */
const cache = new Map<string, FeatureMap>();
const inflight = new Map<string, Promise<FeatureMap | null>>();

/**
 * Módulos del plan del restaurante en contexto. Del perfil de sesión si es su usuario; en Modo Dios
 * (SUPERADMIN operando un local), de GET /restaurants/:id/features. Mientras carga: todo habilitado.
 */
export function usePlanFeatures() {
  const { user, token, restaurantId, isImpersonating } = useAuth();
  const profileHasFeatures = Boolean(!isImpersonating && user?.restaurant?.id === restaurantId && user?.features);
  const fromProfile = profileHasFeatures ? normalizeFeatures(user?.features) : null;
  const [fetched, setFetched] = useState<{ id: string; features: FeatureMap } | null>(null);

  useEffect(() => {
    if (profileHasFeatures || !restaurantId || !token) return;
    let cancelled = false;
    const cached = cache.get(restaurantId);
    if (cached) {
      queueMicrotask(() => {
        if (!cancelled) setFetched({ id: restaurantId, features: cached });
      });
      return () => {
        cancelled = true;
      };
    }
    // Varias pantallas montadas a la vez comparten una sola consulta
    let request = inflight.get(restaurantId);
    if (!request) {
      request = fetch(`/api/restaurants/${encodeURIComponent(restaurantId)}/features`, { cache: 'no-store', headers: { Authorization: `Bearer ${token}` } })
        .then((res) => (res.ok ? res.json() : null))
        .then((data: { features?: unknown } | null) => {
          if (!data) return null;
          const features = normalizeFeatures(data.features);
          cache.set(restaurantId, features);
          return features;
        })
        .catch(() => null)
        .finally(() => inflight.delete(restaurantId));
      inflight.set(restaurantId, request);
    }
    request.then((features) => {
      if (!cancelled && features) setFetched({ id: restaurantId, features });
    });
    return () => {
      cancelled = true;
    };
  }, [profileHasFeatures, restaurantId, token]);

  const known = fromProfile ?? (fetched?.id === restaurantId ? fetched.features : null);
  const features = known ?? ALL_FEATURES_ON;
  // ready: ya se sabe el plan. Las secciones que consultan datos esperan a saberlo (no piden lo que el
  // plan no incluye); el menú lateral y las pestañas se muestran de una vez
  return { features, ready: known !== null, has: (feature: Feature) => features[feature] };
}

/** Olvida los módulos guardados de un restaurante (tras cambiar su plan desde el Centro de Mando) */
export const forgetPlanFeatures = (restaurantId: string) => cache.delete(restaurantId);
