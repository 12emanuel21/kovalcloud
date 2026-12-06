'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Activity,
  BrainCircuit,
  Cloud,
  Database,
  ExternalLink,
  Inbox,
  LifeBuoy,
  Loader2,
  LogIn,
  MessageCircle,
  RefreshCw,
  Server,
  SlidersHorizontal,
  Store,
  TrendingUp,
  X,
  type LucideIcon,
} from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { FEATURES, FEATURE_HINTS, FEATURE_LABELS, forgetPlanFeatures, type FeatureMap, type PlanTier } from '@/lib/plan-features';

const API_URL = '/api';
const REFRESH_MS = 30_000;

type WhatsAppState = 'CONNECTED' | 'WARNING' | 'DISCONNECTED' | 'QR_REQUIRED' | 'ERROR' | 'UNKNOWN' | 'NOT_LINKED';

interface WhatsAppStatus {
  channel: 'META' | 'BAILEYS';
  state: WhatsAppState;
  since: string | null;
  code: string | null;
  message: string | null;
  minutesDown: number | null;
}

interface CommandCenterRow {
  id: string;
  name: string;
  slug: string;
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

interface Ping {
  ok: boolean;
  latencyMs: number | null;
  error?: string;
}

/** GET /superadmin/command-center */
interface CommandCenter {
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

/** Consolas externas (1 clic). Se configuran con NEXT_PUBLIC_LINK_* al construir el frontend */
const QUICK_LINKS: Array<{ label: string; href: string; icon: LucideIcon }> = [
  { label: 'Google AI Studio', href: process.env.NEXT_PUBLIC_LINK_AI_STUDIO || 'https://aistudio.google.com/app/apikey', icon: BrainCircuit },
  { label: 'Facturación Gemini', href: process.env.NEXT_PUBLIC_LINK_GEMINI_BILLING || 'https://console.cloud.google.com/billing', icon: TrendingUp },
  { label: 'Meta WhatsApp Manager', href: process.env.NEXT_PUBLIC_LINK_META_BUSINESS || 'https://business.facebook.com/wa/manage/home/', icon: MessageCircle },
  { label: 'Cloudflare', href: process.env.NEXT_PUBLIC_LINK_CLOUDFLARE || 'https://dash.cloudflare.com/', icon: Cloud },
  { label: 'Hetzner Cloud', href: process.env.NEXT_PUBLIC_LINK_HETZNER || 'https://console.hetzner.cloud/', icon: Server },
];

const cop = (value: number) => `$${Math.round(value).toLocaleString('es-CO')}`;
const usd = (value: number) => `US$${value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: value < 1 ? 4 : 2 })}`;
const ago = (minutes: number | null | undefined) =>
  minutes === null || minutes === undefined ? '' : minutes < 1 ? 'hace instantes' : minutes < 60 ? `hace ${minutes} min` : minutes < 1440 ? `hace ${Math.round(minutes / 60)} h` : `hace ${Math.round(minutes / 1440)} d`;

const WHATSAPP_BADGE: Record<WhatsAppState, { label: string; className: string }> = {
  CONNECTED: { label: '🟢 Conectado', className: 'text-emerald-300' },
  WARNING: { label: '🟡 Inestable', className: 'text-amber-300' },
  QR_REQUIRED: { label: '🟡 Falta escanear QR', className: 'text-amber-300' },
  DISCONNECTED: { label: '🔴 Desconectado', className: 'text-rose-300' },
  ERROR: { label: '🔴 Error de Meta', className: 'text-rose-300' },
  UNKNOWN: { label: '⚪ Sin datos', className: 'text-zinc-400' },
  NOT_LINKED: { label: '⚪ Sin vincular', className: 'text-zinc-500' },
};

const TONE = {
  ok: 'border-emerald-500/30 bg-emerald-500/10',
  warn: 'border-amber-500/40 bg-amber-500/10',
  bad: 'border-rose-500/50 bg-rose-500/15',
} as const;

async function apiErrorMessage(res: Response, fallback: string): Promise<string> {
  const data = await res.json().catch(() => ({}));
  const message = Array.isArray(data.message) ? data.message.join('. ') : data.message;
  return message || fallback;
}

function RadarCard({ title, icon: Icon, tone, value, children, label }: { title: string; icon: LucideIcon; tone: keyof typeof TONE; value: string; children?: React.ReactNode; label: string }) {
  return (
    <section aria-label={label} className={`rounded-2xl border p-4 ${TONE[tone]}`}>
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-bold uppercase tracking-wide text-zinc-300">{title}</p>
        <Icon className="h-4 w-4 text-zinc-300" aria-hidden />
      </div>
      <p className="mt-2 text-lg font-black text-white">{value}</p>
      <div className="mt-1 space-y-1 text-xs text-zinc-300">{children}</div>
    </section>
  );
}

function Kpi({ label, value, hint }: { label: string; value: string; hint: string }) {
  return (
    <div className="rounded-2xl border border-zinc-800 bg-zinc-900 p-4">
      <p className="text-xs text-zinc-400">{label}</p>
      <p className="mt-1 text-2xl font-black tabular-nums text-white">{value}</p>
      <p className="text-xs text-zinc-500">{hint}</p>
    </div>
  );
}

/** Modal "Módulos": encender o apagar funciones puntuales del local (sobre las de su plan) */
function ModulesModal({ row, token, onClose, onSaved }: { row: CommandCenterRow; token: string | null; onClose: () => void; onSaved: (row: Partial<CommandCenterRow>) => void }) {
  const [draft, setDraft] = useState<FeatureMap>(row.features);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const changed = FEATURES.filter((feature) => draft[feature] !== row.features[feature]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`${API_URL}/superadmin/restaurants/${row.id}/plan`, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabledFeatures: Object.fromEntries(changed.map((feature) => [feature, draft[feature]])) }),
      });
      if (!res.ok) throw new Error(await apiErrorMessage(res, 'No se pudieron guardar los módulos'));
      const saved = await res.json();
      forgetPlanFeatures(row.id);
      onSaved({ planTier: saved.planTier, features: saved.features, featureOverrides: saved.featureOverrides });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudieron guardar los módulos');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-0 sm:items-center sm:p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Módulos de ${row.name}`}
        className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-t-2xl border border-zinc-800 bg-zinc-950 p-5 sm:rounded-2xl"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-white">Módulos de {row.name}</h2>
            <p className="text-xs text-zinc-400">Plan {row.planTier}. Los cambios aplican solo a este local.</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Cerrar" className="flex h-11 w-11 items-center justify-center rounded-lg text-zinc-400 hover:bg-zinc-800 hover:text-white">
            <X className="h-5 w-5" />
          </button>
        </div>
        <ul className="mt-4 divide-y divide-zinc-800 rounded-xl border border-zinc-800">
          {FEATURES.map((feature) => (
            <li key={feature} className="flex items-center justify-between gap-3 px-4 py-3">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-white">
                  {FEATURE_LABELS[feature]}
                  {row.featureOverrides[feature] !== undefined && <span className="ml-2 text-[10px] font-bold text-violet-300">PERSONALIZADO</span>}
                </p>
                <p className="text-xs text-zinc-500">{FEATURE_HINTS[feature]}</p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={draft[feature]}
                aria-label={FEATURE_LABELS[feature]}
                onClick={() => setDraft((prev) => ({ ...prev, [feature]: !prev[feature] }))}
                className={`relative inline-flex h-8 w-14 shrink-0 items-center rounded-full border transition ${draft[feature] ? 'border-emerald-400 bg-emerald-500' : 'border-zinc-600 bg-zinc-700'}`}
              >
                <span className={`inline-block h-6 w-6 rounded-full bg-white shadow transition-transform ${draft[feature] ? 'translate-x-7' : 'translate-x-1'}`} />
              </button>
            </li>
          ))}
        </ul>
        {row.features.stockTracking && !draft.stockTracking && (
          <p className="mt-3 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
            Al apagar Stock diario, todos los productos de este local quedan sin control de unidades (ninguno queda bloqueado como agotado).
          </p>
        )}
        {error && (
          <p role="alert" className="mt-3 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-sm text-rose-300">
            {error}
          </p>
        )}
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" onClick={onClose} className="min-h-11 rounded-lg border border-zinc-700 px-4 text-sm font-semibold text-zinc-300 hover:text-white">
            Cancelar
          </button>
          <button
            type="button"
            onClick={save}
            disabled={saving || changed.length === 0}
            className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-violet-600 px-4 text-sm font-bold text-white hover:bg-violet-500 disabled:opacity-50"
          >
            {saving && <Loader2 className="h-4 w-4 animate-spin" />}
            Guardar módulos
          </button>
        </div>
      </div>
    </div>
  );
}

type Filter = 'all' | 'issues' | 'active';

/** SuperAdmin › Centro de Mando: Radar de Catástrofes, accesos rápidos, KPIs y tabla maestra */
export default function CommandCenterPage() {
  const { token, enterAsOwner } = useAuth();
  const router = useRouter();
  const [data, setData] = useState<CommandCenter | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [filter, setFilter] = useState<Filter>('all');
  const [savingId, setSavingId] = useState<string | null>(null);
  const [modulesFor, setModulesFor] = useState<CommandCenterRow | null>(null);

  const load = useCallback(async () => {
    if (!token) return null;
    const res = await fetch(`${API_URL}/superadmin/command-center`, { cache: 'no-store', headers: { Authorization: `Bearer ${token}` } });
    if (!res.ok) throw new Error(await apiErrorMessage(res, 'No se pudo cargar el Centro de Mando'));
    return (await res.json()) as CommandCenter;
  }, [token]);

  const refresh = useCallback(async () => {
    setRefreshing(true);
    try {
      const next = await load();
      if (next) {
        setData(next);
        setError(null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo cargar el Centro de Mando');
    } finally {
      setRefreshing(false);
    }
  }, [load]);

  // Carga inicial y refresco en vivo cada 30 s (el radar refleja caídas y reconexiones)
  useEffect(() => {
    let cancelled = false;
    const run = () =>
      load()
        .then((next) => {
          if (!cancelled && next) {
            setData(next);
            setError(null);
          }
        })
        .catch((err: unknown) => {
          if (!cancelled) setError(err instanceof Error ? err.message : 'No se pudo cargar el Centro de Mando');
        });
    run();
    const interval = setInterval(run, REFRESH_MS);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [load]);

  const updateRow = (id: string, patch: Partial<CommandCenterRow>) =>
    setData((prev) => (prev ? { ...prev, restaurants: prev.restaurants.map((r) => (r.id === id ? { ...r, ...patch } : r)) } : prev));

  const changePlan = async (row: CommandCenterRow, planTier: PlanTier) => {
    if (planTier === row.planTier) return;
    setSavingId(row.id);
    setError(null);
    try {
      const res = await fetch(`${API_URL}/superadmin/restaurants/${row.id}/plan`, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ planTier }),
      });
      if (!res.ok) throw new Error(await apiErrorMessage(res, 'No se pudo cambiar el plan'));
      const saved = await res.json();
      forgetPlanFeatures(row.id);
      updateRow(row.id, { planTier: saved.planTier, features: saved.features, featureOverrides: saved.featureOverrides });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo cambiar el plan');
    } finally {
      setSavingId(null);
    }
  };

  const saveEstimate = async (row: CommandCenterRow, raw: string) => {
    const value = raw.trim() === '' ? null : Number(raw);
    if (value !== null && (!Number.isInteger(value) || value < 0)) {
      setError('Escribe un número entero (0 o más) o déjalo vacío.');
      return;
    }
    if (value === row.estimatedDailyOrders) return;
    setSavingId(row.id);
    try {
      const res = await fetch(`${API_URL}/admin/restaurants/${row.id}/profile`, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ estimatedDailyOrders: value }),
      });
      if (!res.ok) throw new Error(await apiErrorMessage(res, 'No se pudo guardar el estimado'));
      updateRow(row.id, { estimatedDailyOrders: value });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar el estimado');
    } finally {
      setSavingId(null);
    }
  };

  const godMode = (row: CommandCenterRow) => {
    enterAsOwner({ id: row.id, name: row.name, slug: row.slug });
    router.push('/dashboard');
  };

  const rows = useMemo(() => {
    const list = data?.restaurants ?? [];
    if (filter === 'issues') return list.filter((row) => row.hasIssues);
    if (filter === 'active') return [...list].sort((a, b) => b.ordersToday - a.ordersToday || b.avgDailyOrders30 - a.avgDailyOrders30).slice(0, 15);
    return list;
  }, [data, filter]);

  const radar = data?.radar;
  const infra = radar?.infrastructure;
  const infraOk = Boolean(infra?.database.ok && (infra.redis.ok || !infra.redis.configured) && infra.baileysService.ok);
  const issuesCount = data?.restaurants.filter((row) => row.hasIssues).length ?? 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-black tracking-tight text-white md:text-3xl">Centro de Mando</h1>
          <p className="mt-1 text-sm text-zinc-400">
            Toda la red KobePOS en vivo{data ? ` · actualizado ${new Date(data.generatedAt).toLocaleTimeString('es-CO', { hour: 'numeric', minute: '2-digit' })}` : ''}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {/* Interesados de la landing sin atender */}
          {data && (
            <Link
              href="/admin/leads"
              className={`inline-flex min-h-11 items-center gap-2 rounded-xl border px-3 text-sm font-semibold transition ${
                data.newLeadsCount
                  ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25'
                  : 'border-zinc-700 text-zinc-300 hover:bg-zinc-800'
              }`}
            >
              <Inbox className="h-4 w-4" aria-hidden />
              {data.newLeadsCount
                ? `${data.newLeadsCount} ${data.newLeadsCount === 1 ? 'interesado nuevo' : 'interesados nuevos'}`
                : 'Interesados'}
              {data.newLeadsCount ? <span className="text-emerald-300/80">· Ver bandeja</span> : null}
            </Link>
          )}
          <button
            type="button"
            onClick={refresh}
            disabled={refreshing}
            className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-zinc-700 px-3 text-sm text-zinc-300 transition hover:bg-zinc-800 disabled:opacity-50"
          >
            <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} /> Actualizar
          </button>
        </div>
      </div>

      {error && (
        <p role="alert" className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-sm text-rose-300">
          {error}
        </p>
      )}

      {/* Radar de Catástrofes */}
      <div aria-label="Radar de Catástrofes" role="region" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {!radar ? (
          Array.from({ length: 4 }).map((_, i) => <div key={i} className="h-32 animate-pulse rounded-2xl border border-zinc-800 bg-zinc-900" />)
        ) : (
          <>
            <RadarCard
              label="Salud Gemini IA"
              title="Salud Gemini IA"
              icon={BrainCircuit}
              tone={radar.gemini.status === 'ALERT' ? 'bad' : radar.gemini.status === 'RECENT' ? 'warn' : 'ok'}
              value={radar.gemini.status === 'ALERT' ? 'Alerta de cuota o saldo' : radar.gemini.status === 'RECENT' ? 'Recuperada' : 'Saludable'}
            >
              {radar.gemini.lastError ? (
                <>
                  <p className="font-mono">{radar.gemini.lastError.code}</p>
                  <p className="line-clamp-2 text-zinc-400" title={radar.gemini.lastError.message}>
                    {radar.gemini.lastError.message}
                  </p>
                  <p>Último error {ago(radar.gemini.lastError.minutesAgo)}</p>
                </>
              ) : (
                <p>Sin errores de cuota, saldo ni clave</p>
              )}
            </RadarCard>
            <RadarCard
              label="Sesiones WhatsApp"
              title="Sesiones WhatsApp"
              icon={MessageCircle}
              tone={radar.whatsapp.failing.some((f) => f.state === 'DISCONNECTED' || f.state === 'ERROR') ? 'bad' : radar.whatsapp.failing.length ? 'warn' : 'ok'}
              value={`${radar.whatsapp.connected}/${radar.whatsapp.total} conectadas`}
            >
              {radar.whatsapp.failing.length === 0 ? (
                <p>Todas las líneas responden</p>
              ) : (
                <ul className="space-y-0.5">
                  {radar.whatsapp.failing.slice(0, 4).map((f) => (
                    <li key={f.restaurantId} className="truncate">
                      <span className={WHATSAPP_BADGE[f.state].className}>{WHATSAPP_BADGE[f.state].label}</span> {f.name}
                      <span className="text-zinc-400">
                        {' '}
                        · {f.channel === 'META' ? 'Meta' : 'Baileys'}
                        {f.minutesDown !== null ? ` · ${ago(f.minutesDown)}` : ''}
                      </span>
                    </li>
                  ))}
                  {radar.whatsapp.failing.length > 4 && <li>…y {radar.whatsapp.failing.length - 4} más</li>}
                </ul>
              )}
            </RadarCard>
            <RadarCard label="Infraestructura" title="Infraestructura" icon={Database} tone={infraOk ? 'ok' : 'bad'} value={infraOk ? 'Operativa' : 'Con fallas'}>
              <p>
                {infra!.database.ok ? '🟢' : '🔴'} Base de datos{infra!.database.latencyMs !== null ? ` · ${infra!.database.latencyMs} ms` : ''}
              </p>
              <p>
                {!infra!.redis.configured ? '⚪' : infra!.redis.ok ? '🟢' : '🔴'} Redis
                {infra!.redis.latencyMs !== null ? ` · ${infra!.redis.latencyMs} ms` : !infra!.redis.configured ? ' · no configurado' : ''}
              </p>
              <p>
                {infra!.baileysService.ok ? '🟢' : '🔴'} Servicio WhatsApp (Baileys){infra!.baileysService.ok ? ` · ${infra!.baileysService.sessions} sesiones` : ''}
              </p>
            </RadarCard>
            <RadarCard
              label="Tickets de soporte abiertos"
              title="Soporte"
              icon={LifeBuoy}
              tone={radar.supportTickets.open > 0 ? 'warn' : 'ok'}
              value={`${radar.supportTickets.open} ${radar.supportTickets.open === 1 ? 'ticket abierto' : 'tickets abiertos'}`}
            >
              <Link href="/admin/tickets" className="font-semibold text-violet-300 hover:underline">
                Ver Soporte Global →
              </Link>
            </RadarCard>
          </>
        )}
      </div>

      {/* Accesos rápidos externos */}
      <nav aria-label="Accesos rápidos" className="flex flex-wrap gap-2">
        {QUICK_LINKS.map(({ label, href, icon: Icon }) => (
          <a
            key={label}
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-zinc-700 bg-zinc-900 px-3 text-xs font-semibold text-zinc-200 transition hover:border-violet-500/50 hover:text-white"
          >
            <Icon className="h-4 w-4 text-violet-300" aria-hidden />
            {label}
            <ExternalLink className="h-3 w-3 text-zinc-500" aria-hidden />
          </a>
        ))}
      </nav>

      {/* KPIs globales */}
      {data && (
        <section aria-label="KPIs globales" className="grid grid-cols-2 gap-3 xl:grid-cols-4">
          <Kpi
            label="Restaurantes activos"
            value={`${data.summary.restaurants.active}`}
            hint={`de ${data.summary.restaurants.total}${data.summary.restaurants.suspended ? ` · ${data.summary.restaurants.suspended} suspendidos` : ''}`}
          />
          <Kpi label="Pedidos hoy (toda la red)" value={data.summary.ordersToday.toLocaleString('es-CO')} hint={`${cop(data.summary.salesToday)} en ventas`} />
          <Kpi label="Pedidos del mes" value={data.summary.ordersMonth.toLocaleString('es-CO')} hint={`${cop(data.summary.salesMonth)} en ventas`} />
          <Kpi
            label="Gasto IA del mes"
            value={cop(data.summary.aiCostMonth.cop)}
            hint={`${usd(data.summary.aiCostMonth.usd)} · proyección ${cop(data.summary.aiProjectionMonth.cop)}`}
          />
        </section>
      )}

      {/* Tabla maestra */}
      <section aria-label="Tabla maestra de restaurantes" className="overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-900">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800 px-4 py-3">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
            <Store className="h-4 w-4 text-violet-300" /> Restaurantes
          </h2>
          <div role="tablist" aria-label="Filtro" className="flex gap-1 rounded-xl border border-zinc-800 bg-zinc-950 p-1">
            {(
              [
                ['all', 'Todos'],
                ['issues', `Con fallas${issuesCount ? ` (${issuesCount})` : ''}`],
                ['active', 'Más activos'],
              ] as Array<[Filter, string]>
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={filter === id}
                onClick={() => setFilter(id)}
                className={`min-h-9 rounded-lg px-3 text-xs font-semibold transition ${filter === id ? 'bg-violet-600 text-white' : 'text-zinc-400 hover:text-white'}`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1100px] text-left text-sm">
            <thead className="border-b border-zinc-800 text-xs uppercase tracking-wider text-zinc-500">
              <tr>
                <th className="px-4 py-3 font-semibold">Restaurante</th>
                <th className="px-3 py-3 font-semibold">Plan</th>
                <th className="px-3 py-3 font-semibold">WhatsApp</th>
                <th className="px-3 py-3 text-right font-semibold">Pedidos hoy</th>
                <th className="px-3 py-3 text-center font-semibold">Prom. real/día · Estimado</th>
                <th className="px-3 py-3 text-right font-semibold">Mesas</th>
                <th className="px-3 py-3 text-right font-semibold">IA del mes</th>
                <th className="px-4 py-3 text-right font-semibold">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800">
              {!data ? (
                <tr>
                  <td colSpan={8} className="px-4 py-10 text-center text-zinc-500">
                    <Loader2 className="mx-auto h-5 w-5 animate-spin" />
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-10 text-center text-sm text-zinc-500">
                    {filter === 'issues' ? '¡Ningún local con fallas! 🎉' : 'Aún no hay restaurantes.'}
                  </td>
                </tr>
              ) : (
                rows.map((row) => {
                  const badge = WHATSAPP_BADGE[row.whatsapp.state];
                  return (
                    <tr key={row.id} className={row.hasIssues ? 'bg-rose-500/5' : ''}>
                      <td className="px-4 py-3">
                        <p className="font-semibold text-white">{row.name}</p>
                        <p className="font-mono text-xs text-zinc-500">
                          {row.slug}
                          {row.suspended && <span className="ml-2 font-sans font-bold text-amber-300">Suspendido</span>}
                        </p>
                      </td>
                      <td className="px-3 py-3">
                        <select
                          aria-label={`Plan de ${row.name}`}
                          value={row.planTier}
                          disabled={savingId === row.id}
                          onChange={(e) => changePlan(row, e.target.value as PlanTier)}
                          className="h-10 rounded-lg border border-zinc-700 bg-zinc-950 px-2 text-sm font-semibold text-white outline-none focus:border-violet-500 disabled:opacity-50"
                        >
                          <option value="PLUS">Plus</option>
                          <option value="PRO">Pro</option>
                          <option value="CUSTOM">Personalizado</option>
                        </select>
                      </td>
                      <td className="px-3 py-3">
                        <p className={`text-sm font-semibold ${badge.className}`} title={row.whatsapp.message ?? undefined}>
                          {badge.label}
                        </p>
                        <p className="text-xs text-zinc-500">
                          {row.whatsapp.channel === 'META' ? 'Meta Cloud API' : 'Baileys'}
                          {row.whatsapp.minutesDown !== null ? ` · ${ago(row.whatsapp.minutesDown)}` : ''}
                        </p>
                      </td>
                      <td className="px-3 py-3 text-right text-base font-bold tabular-nums text-white">{row.ordersToday}</td>
                      <td className="px-3 py-3">
                        <div className="flex items-center justify-center gap-2">
                          <span className="tabular-nums text-zinc-200" title="Promedio real de pedidos/día (últimos 30 días)">
                            {row.avgDailyOrders30}
                          </span>
                          <span className="text-zinc-600">·</span>
                          <input
                            key={`est-${row.estimatedDailyOrders ?? ''}`}
                            type="number"
                            inputMode="numeric"
                            min={0}
                            defaultValue={row.estimatedDailyOrders ?? ''}
                            placeholder="—"
                            disabled={savingId === row.id}
                            onBlur={(e) => saveEstimate(row, e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') e.currentTarget.blur();
                            }}
                            aria-label={`Pedidos estimados por día de ${row.name}`}
                            className="h-10 w-20 rounded-lg border border-zinc-700 bg-zinc-950 px-2 text-center text-sm text-white outline-none focus:border-violet-500 disabled:opacity-50"
                          />
                        </div>
                      </td>
                      <td className="px-3 py-3 text-right tabular-nums text-zinc-300">{row.declaredTableCount ?? '—'}</td>
                      <td className="px-3 py-3 text-right">
                        <p className="tabular-nums text-zinc-200">{cop(row.aiCostMonthCop)}</p>
                        <p className="text-xs text-zinc-500">{usd(row.aiCostMonthUsd)}</p>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setModulesFor(row)}
                            className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-zinc-700 px-3 text-xs font-semibold text-zinc-200 hover:border-violet-500/50 hover:text-white"
                          >
                            <SlidersHorizontal className="h-3.5 w-3.5" /> Módulos
                          </button>
                          <button
                            type="button"
                            onClick={() => godMode(row)}
                            className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-orange-500/40 bg-orange-500/10 px-3 text-xs font-semibold text-orange-300 hover:bg-orange-500/20"
                          >
                            <LogIn className="h-3.5 w-3.5" /> Modo Dios
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        <p className="flex items-center gap-1.5 border-t border-zinc-800 px-4 py-2 text-[11px] text-zinc-500">
          <Activity className="h-3 w-3" /> Promedio real de los últimos 30 días vs. pedidos/día declarados (editable). Se actualiza solo cada 30 s.
        </p>
      </section>

      {modulesFor && (
        <ModulesModal
          row={modulesFor}
          token={token}
          onClose={() => setModulesFor(null)}
          onSaved={(patch) => updateRow(modulesFor.id, patch)}
        />
      )}
    </div>
  );
}

