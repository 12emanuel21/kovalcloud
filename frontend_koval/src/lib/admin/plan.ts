import type { PlanTier } from '@/lib/plan-features';

export const PLAN_LABELS: Record<PlanTier, string> = { PLUS: 'Plus', PRO: 'Pro', CUSTOM: 'Personalizado' };

/** Nivel de plan seguro: cualquier valor desconocido o vacío se trata como PRO (igual que el backend) */
export function resolvePlanTier(value: unknown): PlanTier {
  return value === 'PLUS' || value === 'PRO' || value === 'CUSTOM' ? value : 'PRO';
}
