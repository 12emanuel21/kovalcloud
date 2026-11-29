/**
 * Planes comerciales y módulos por restaurante (Centro de Mando del SuperAdmin).
 *
 * - planTier: PLUS | PRO | CUSTOM. PRO (el de todos los locales existentes) deja todo habilitado.
 * - enabledFeatures: overrides por módulo sobre los del nivel (null = solo los del nivel).
 * - CUSTOM parte de PRO y se ajusta con los overrides.
 */
export const FEATURES = ['multiBranch', 'stockTracking', 'reservations', 'promotions', 'satisfactionSurvey', 'pdfTickets', 'analytics'] as const;
export type Feature = (typeof FEATURES)[number];
export type FeatureMap = Record<Feature, boolean>;

export const PLAN_TIERS = ['PLUS', 'PRO', 'CUSTOM'] as const;
export type PlanTier = (typeof PLAN_TIERS)[number];

export const FEATURE_LABELS: Record<Feature, string> = {
  multiBranch: 'Multisede',
  stockTracking: 'Stock diario',
  reservations: 'Reservas de mesa',
  promotions: 'Promociones',
  satisfactionSurvey: 'Encuesta de satisfacción',
  pdfTickets: 'Comandas y comprobantes PDF',
  analytics: 'Analítica de ventas',
};

const ALL_ON: FeatureMap = {
  multiBranch: true,
  stockTracking: true,
  reservations: true,
  promotions: true,
  satisfactionSurvey: true,
  pdfTickets: true,
  analytics: true,
};

/** Módulos de cada nivel (sin overrides) */
export const PLAN_DEFAULTS: Record<PlanTier, FeatureMap> = {
  PRO: ALL_ON,
  CUSTOM: ALL_ON,
  // Plus: lo esencial para vender por WhatsApp y la carta (promos y comandas), sin módulos avanzados
  PLUS: {
    multiBranch: false,
    stockTracking: false,
    reservations: false,
    promotions: true,
    satisfactionSurvey: false,
    pdfTickets: true,
    analytics: false,
  },
};

/** Nivel válido; cualquier otro valor (o vacío) es PRO: nunca se oculta nada por un dato raro */
export const resolvePlanTier = (value: unknown): PlanTier => (PLAN_TIERS.includes(value as PlanTier) ? (value as PlanTier) : 'PRO');

/** Solo módulos conocidos con valor booleano (lo demás se ignora) */
export function sanitizeFeatureOverrides(value: unknown): Partial<FeatureMap> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const overrides: Partial<FeatureMap> = {};
  for (const feature of FEATURES) {
    const flag = (value as Record<string, unknown>)[feature];
    if (typeof flag === 'boolean') overrides[feature] = flag;
  }
  return overrides;
}

/** Módulos efectivos de un restaurante: los de su nivel + sus overrides */
export function resolveFeatures(restaurant: { planTier?: unknown; enabledFeatures?: unknown } | null | undefined): FeatureMap {
  const tier = resolvePlanTier(restaurant?.planTier);
  return { ...PLAN_DEFAULTS[tier], ...sanitizeFeatureOverrides(restaurant?.enabledFeatures) };
}

export const hasFeature = (restaurant: { planTier?: unknown; enabledFeatures?: unknown } | null | undefined, feature: Feature) =>
  resolveFeatures(restaurant)[feature];

export const featureDisabledMessage = (feature: Feature) =>
  `Tu plan no incluye el módulo "${FEATURE_LABELS[feature]}". Escríbenos para activarlo.`;
