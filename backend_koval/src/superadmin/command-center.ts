import { resolveFeatures, resolvePlanTier, sanitizeFeatureOverrides, type FeatureMap, type PlanTier } from '../plans/plan-features';
import type { PingResult } from '../health/infra-ping';

/** Evento abierto (o reciente) del Radar */
export interface RadarEvent {
  id: string;
  restaurantId: string | null;
  service: string;
  severity: string;
  code: string;
  message: string;
  lastSeenAt: Date;
  createdAt: Date;
  resolvedAt: Date | null;
}

export interface CommandCenterRestaurant {
  id: string;
  name: string;
  slug: string;
  planTier: string | null;
  enabledFeatures: unknown;
  estimatedDailyOrders: number | null;
  declaredTableCount: number | null;
  whatsappPhoneId: string | null;
  hasMetaToken: boolean;
  whatsappBotNumber: string | null;
  users: Array<{ isActive: boolean }>;
}

type CountGroup = { restaurantId: string | null; _count: { _all: number }; _sum?: { total?: number | null; estimatedCostUsd?: number | null } };

export type WhatsAppState = 'CONNECTED' | 'WARNING' | 'DISCONNECTED' | 'QR_REQUIRED' | 'ERROR' | 'UNKNOWN' | 'NOT_LINKED';

export interface CommandCenterInput {
  now: Date;
  monthStart: Date;
  usdCopRate: number;
  restaurants: CommandCenterRestaurant[];
  ordersToday: CountGroup[];
  ordersMonth: CountGroup[];
  orders30: CountGroup[];
  aiMonth: CountGroup[];
  /** Eventos sin resolver + resueltos en las últimas horas (para "hubo errores hace poco") */
  events: RadarEvent[];
  database: PingResult;
  redis: PingResult & { configured: boolean };
  baileys: PingResult & { sessions: Map<string, string> };
  openTickets: number;
}

/** Ventana en la que un error ya resuelto de Gemini todavía se avisa ("hubo errores en las últimas horas") */
export const GEMINI_RECENT_HOURS = 6;
const round = (value: number, digits = 2) => Math.round(value * 10 ** digits) / 10 ** digits;
const minutesAgo = (date: Date, now: Date) => Math.max(0, Math.round((now.getTime() - new Date(date).getTime()) / 60_000));

/**
 * Estado de WhatsApp de un local. Meta (credenciales oficiales): conectado salvo un error abierto.
 * Baileys: manda la sesión viva de whatsapp_service; si no hay sesión, el evento abierto; una línea
 * que alguna vez se vinculó (whatsappBotNumber) y no tiene sesión cuenta como desconectada.
 */
export function whatsappStatusOf(
  restaurant: CommandCenterRestaurant,
  openEvents: RadarEvent[],
  baileys: { ok: boolean; sessions: Map<string, string> },
): { channel: 'META' | 'BAILEYS'; state: WhatsAppState; since: Date | null; code: string | null; message: string | null } {
  const viaMeta = Boolean(restaurant.whatsappPhoneId && restaurant.hasMetaToken);
  const channel: 'META' | 'BAILEYS' = viaMeta ? 'META' : 'BAILEYS';
  const events = openEvents
    .filter((event) => event.restaurantId === restaurant.id && event.service === (viaMeta ? 'META_WHATSAPP' : 'BAILEYS'))
    .sort((a, b) => (a.severity === b.severity ? +b.lastSeenAt - +a.lastSeenAt : a.severity === 'CRITICAL' ? -1 : 1));
  const event = events[0] ?? null;
  const fromEvent = (state: WhatsAppState) => ({ channel, state, since: event?.createdAt ?? null, code: event?.code ?? null, message: event?.message ?? null });

  if (viaMeta) {
    if (!event) return { channel, state: 'CONNECTED', since: null, code: null, message: null };
    return fromEvent(event.severity === 'CRITICAL' ? 'ERROR' : 'WARNING');
  }
  const live = baileys.sessions.get(restaurant.id);
  if (live === 'CONNECTED') return { channel, state: 'CONNECTED', since: null, code: null, message: null };
  if (event) return fromEvent(event.code === 'QR_REQUIRED' ? 'QR_REQUIRED' : event.severity === 'CRITICAL' ? 'DISCONNECTED' : 'WARNING');
  if (live === 'QR_READY') return { channel, state: 'QR_REQUIRED', since: null, code: 'QR_REQUIRED', message: 'Esperando que escaneen el QR' };
  if (!baileys.ok) return { channel, state: restaurant.whatsappBotNumber || live ? 'UNKNOWN' : 'NOT_LINKED', since: null, code: null, message: null };
  if (live || restaurant.whatsappBotNumber) return { channel, state: 'DISCONNECTED', since: null, code: 'SESSION_DISCONNECTED', message: 'Sin sesión activa de WhatsApp' };
  return { channel, state: 'NOT_LINKED', since: null, code: null, message: null };
}

const FAILING_STATES: WhatsAppState[] = ['DISCONNECTED', 'QR_REQUIRED', 'ERROR', 'WARNING'];

/** GET /superadmin/command-center: resumen global, Radar de Catástrofes y tabla maestra */
export function buildCommandCenter(input: CommandCenterInput) {
  const { now, usdCopRate: rate } = input;
  const byId = (groups: CountGroup[]) => new Map(groups.filter((g) => g.restaurantId).map((g) => [g.restaurantId!, g]));
  const today = byId(input.ordersToday);
  const month = byId(input.ordersMonth);
  const last30 = byId(input.orders30);
  const ai = byId(input.aiMonth);
  const open = input.events.filter((event) => !event.resolvedAt);

  const rows = input.restaurants.map((restaurant) => {
    const whatsapp = whatsappStatusOf(restaurant, open, input.baileys);
    const aiUsd = ai.get(restaurant.id)?._sum?.estimatedCostUsd ?? 0;
    const suspended = restaurant.users.length > 0 && restaurant.users.every((user) => !user.isActive);
    const ordersToday = today.get(restaurant.id)?._count._all ?? 0;
    const tier: PlanTier = resolvePlanTier(restaurant.planTier);
    return {
      id: restaurant.id,
      name: restaurant.name,
      slug: restaurant.slug,
      planTier: tier,
      features: resolveFeatures(restaurant),
      featureOverrides: sanitizeFeatureOverrides(restaurant.enabledFeatures),
      suspended,
      whatsapp: { ...whatsapp, minutesDown: whatsapp.since ? minutesAgo(whatsapp.since, now) : null },
      ordersToday,
      ordersMonth: month.get(restaurant.id)?._count._all ?? 0,
      salesMonth: round(month.get(restaurant.id)?._sum?.total ?? 0, 0),
      avgDailyOrders30: round((last30.get(restaurant.id)?._count._all ?? 0) / 30, 1),
      estimatedDailyOrders: restaurant.estimatedDailyOrders,
      declaredTableCount: restaurant.declaredTableCount,
      aiCostMonthUsd: round(aiUsd, 4),
      aiCostMonthCop: round(aiUsd * rate, 0),
      hasIssues: FAILING_STATES.includes(whatsapp.state),
    };
  });

  // Gemini: alerta abierta = rojo; resuelta hace menos de GEMINI_RECENT_HOURS = aviso; si no, sano
  const geminiEvents = input.events
    .filter((event) => event.service === 'GEMINI')
    .sort((a, b) => +new Date(b.lastSeenAt) - +new Date(a.lastSeenAt));
  const geminiOpen = geminiEvents.filter((event) => !event.resolvedAt);
  const geminiRecent = geminiEvents.filter((event) => now.getTime() - new Date(event.lastSeenAt).getTime() <= GEMINI_RECENT_HOURS * 3_600_000);
  const lastGemini = geminiOpen[0] ?? geminiRecent[0] ?? null;

  const linked = rows.filter((row) => row.whatsapp.state !== 'NOT_LINKED');
  const failing = rows
    .filter((row) => row.hasIssues)
    .map((row) => ({ restaurantId: row.id, name: row.name, ...row.whatsapp }))
    .sort((a, b) => (b.minutesDown ?? -1) - (a.minutesDown ?? -1));

  // Proyección lineal del gasto de IA del mes (lo gastado / días transcurridos x días del mes)
  const aiMonthUsd = input.aiMonth.reduce((sum, group) => sum + (group._sum?.estimatedCostUsd ?? 0), 0);
  const elapsedDays = Math.max(1, (now.getTime() - input.monthStart.getTime()) / 86_400_000);
  const local = new Date(input.monthStart.getTime() + 12 * 3_600_000);
  const daysInMonth = new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth() + 1, 0)).getUTCDate();
  const projectedUsd = (aiMonthUsd / elapsedDays) * daysInMonth;
  const sum = (groups: CountGroup[], pick: (g: CountGroup) => number) => groups.reduce((total, group) => total + pick(group), 0);
  const suspended = rows.filter((row) => row.suspended).length;

  return {
    generatedAt: now.toISOString(),
    usdCopRate: rate,
    summary: {
      restaurants: { total: rows.length, active: rows.length - suspended, suspended },
      ordersToday: sum(input.ordersToday, (g) => g._count._all),
      ordersMonth: sum(input.ordersMonth, (g) => g._count._all),
      salesToday: round(sum(input.ordersToday, (g) => g._sum?.total ?? 0), 0),
      salesMonth: round(sum(input.ordersMonth, (g) => g._sum?.total ?? 0), 0),
      aiCostMonth: { usd: round(aiMonthUsd, 4), cop: round(aiMonthUsd * rate, 0) },
      aiProjectionMonth: { usd: round(projectedUsd, 4), cop: round(projectedUsd * rate, 0) },
    },
    radar: {
      gemini: {
        status: geminiOpen.length > 0 ? ('ALERT' as const) : geminiRecent.length > 0 ? ('RECENT' as const) : ('OK' as const),
        openAlerts: geminiOpen.length,
        lastError: lastGemini
          ? {
              code: lastGemini.code,
              message: lastGemini.message,
              at: lastGemini.lastSeenAt,
              minutesAgo: minutesAgo(lastGemini.lastSeenAt, now),
              resolved: Boolean(lastGemini.resolvedAt),
            }
          : null,
      },
      infrastructure: {
        database: input.database,
        redis: input.redis,
        baileysService: { ok: input.baileys.ok, latencyMs: input.baileys.latencyMs, error: input.baileys.error, sessions: input.baileys.sessions.size },
      },
      whatsapp: {
        // Meta con límite de envío sigue conectada; Baileys reintentando no
        connected: linked.filter((row) => row.whatsapp.state === 'CONNECTED' || (row.whatsapp.state === 'WARNING' && row.whatsapp.channel === 'META')).length,
        total: linked.length,
        failing,
      },
      supportTickets: { open: input.openTickets },
    },
    restaurants: rows,
  };
}

export type CommandCenter = ReturnType<typeof buildCommandCenter>;
export type { FeatureMap };
