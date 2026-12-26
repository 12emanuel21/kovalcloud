import type { UserRole } from '@/lib/roles';
import type { FeatureMap, PlanTier } from '@/lib/plan-features';

export interface TenantUser {
  id: string;
  email: string;
  name: string;
  role: UserRole;
}

/** Identificación mínima de un restaurante (lo que necesita el Modo Dios) */
export interface RestaurantRef {
  id: string;
  name: string;
  slug: string;
}

/** Restaurante tal como lo devuelve GET /admin/restaurants */
export interface AdminRestaurant extends RestaurantRef {
  subdomain: string;
  createdAt: string;
  owner: TenantUser | null;
  users: TenantUser[];
  plan?: { id: string; name: string } | null;
  /** Perfil para cotizar (solo SuperAdmin): pedidos aproximados por día y mesas declaradas */
  estimatedDailyOrders?: number | null;
  declaredTableCount?: number | null;
  /** Nivel de plan crudo (valor desconocido o vacío = PRO, ver resolvePlanTier) */
  planTier?: string | null;
  /** Overrides de módulos sobre los del nivel (crudo; null = solo los del nivel) */
  enabledFeatures?: Partial<FeatureMap> | null;
}

export type WhatsAppState = 'CONNECTED' | 'WARNING' | 'DISCONNECTED' | 'QR_REQUIRED' | 'ERROR' | 'UNKNOWN' | 'NOT_LINKED';

export interface WhatsAppStatus {
  channel: 'META' | 'BAILEYS';
  state: WhatsAppState;
  since: string | null;
  code: string | null;
  message: string | null;
  minutesDown: number | null;
}

/** Fila de GET /superadmin/command-center */
export interface CommandCenterRow extends RestaurantRef {
  planTier: PlanTier;
  features: FeatureMap;
  featureOverrides: Partial<FeatureMap>;
  suspended: boolean;
  whatsapp: WhatsAppStatus;
  ordersToday: number;
  ordersMonth: number;
  salesMonth: number;
  avgDailyOrders30: number;
  estimatedDailyOrders: number | null;
  declaredTableCount: number | null;
  aiCostMonthUsd: number;
  aiCostMonthCop: number;
  hasIssues: boolean;
}

export interface Ping {
  ok: boolean;
  latencyMs: number | null;
  error?: string;
}

/** GET /superadmin/command-center */
export interface CommandCenter {
  generatedAt: string;
  usdCopRate: number;
  summary: {
    restaurants: { total: number; active: number; suspended: number };
    ordersToday: number;
    ordersMonth: number;
    salesToday: number;
    salesMonth: number;
    aiCostMonth: { usd: number; cop: number };
    aiProjectionMonth: { usd: number; cop: number };
  };
  radar: {
    gemini: { status: 'OK' | 'RECENT' | 'ALERT'; openAlerts: number; lastError: { code: string; message: string; minutesAgo: number; resolved: boolean } | null };
    infrastructure: { database: Ping; redis: Ping & { configured: boolean }; baileysService: Ping & { sessions: number } };
    whatsapp: { connected: number; total: number; failing: Array<WhatsAppStatus & { restaurantId: string; name: string }> };
    supportTickets: { open: number };
  };
  restaurants: CommandCenterRow[];
  /** Interesados de la landing sin atender (estado NEW) */
  newLeadsCount?: number;
}
