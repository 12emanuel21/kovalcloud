'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Calculator, Loader2, RefreshCw } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';

const API_URL = '/api';

interface UsageTotals {
  calls: number;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  costUsd: number;
  costCop: number;
}

interface AiUsageRow {
  restaurantId: string;
  name: string;
  slug: string;
  estimatedDailyOrders: number | null;
  declaredTableCount: number | null;
  activeTables: number;
  month: UsageTotals;
  last30Days: UsageTotals;
  orders30Days: number;
  avgCostPerOrderUsd: number | null;
  avgCostPerOrderCop: number | null;
  projectedMonthlyUsd: number;
  projectedMonthlyCop: number;
  projectionBasis: 'ESTIMATED_DAILY_ORDERS' | 'LAST_30_DAYS';
}

/** GET /admin/ai-usage */
interface AiUsageReport {
  usdCopRate: number;
  monthStart: string;
  rows: AiUsageRow[];
  totals: { month: UsageTotals; last30Days: UsageTotals; orders30Days: number };
  platformAvgCostPerOrderUsd: number | null;
  unattributed: UsageTotals;
  /** USD por mensaje de marketing con la API oficial de Meta (Baileys = $0) */
  metaMarketingMessageUsd?: number;
}

const usd = (value: number) => `US$${value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: value < 1 ? 4 : 2 })}`;
const cop = (value: number) => `$${Math.round(value).toLocaleString('es-CO')}`;
/** Montos de pocos pesos (costo por pedido): con decimales, "$2,8" en vez de "$3" */
const copSmall = (value: number) => (value < 100 ? `$${value.toLocaleString('es-CO', { maximumFractionDigits: 2 })}` : cop(value));
const tokens = (value: number) => (value >= 1_000_000 ? `${(value / 1_000_000).toFixed(2)} M` : value >= 1000 ? `${(value / 1000).toFixed(1)} k` : String(value));

/** Respaldo para la calculadora sin datos reales: ~3 llamadas por pedido de ~3.000 tokens con gemini-2.5-flash */
const FALLBACK_COST_PER_ORDER_USD = 0.004;
/** Respaldo de la tarifa de Meta por mensaje de marketing a Colombia si el backend no la envía */
const FALLBACK_META_MARKETING_USD = 0.0125;

async function apiErrorMessage(res: Response, fallback: string): Promise<string> {
  const data = await res.json().catch(() => ({}));
  const message = Array.isArray(data.message) ? data.message.join('. ') : data.message;
  return message || fallback;
}

/** SuperAdmin › Consumo IA y Costos: tokens y costo real estimado por restaurante + calculadora para cotizar */
export default function AiUsagePage() {
  const { token } = useAuth();
  const [report, setReport] = useState<AiUsageReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [dailyOrders, setDailyOrders] = useState(30);
  const [costPerOrder, setCostPerOrder] = useState<string>('');
  // Campañas: con Baileys (WhatsApp Web) los envíos no cuestan; con la API oficial de Meta, por mensaje
  const [usesMetaApi, setUsesMetaApi] = useState(false);
  const [campaignMessages, setCampaignMessages] = useState(1000);
  const [metaPrice, setMetaPrice] = useState<string>('');

  const load = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      const res = await fetch(`${API_URL}/admin/ai-usage`, { cache: 'no-store', headers: { Authorization: `Bearer ${token}` } });
      if (!res.ok) throw new Error(await apiErrorMessage(res, 'No se pudo cargar el consumo de IA'));
      setReport(await res.json());
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo cargar el consumo de IA');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    fetch(`${API_URL}/admin/ai-usage`, { cache: 'no-store', headers: { Authorization: `Bearer ${token}` } })
      .then(async (res) => {
        if (!res.ok) throw new Error(await apiErrorMessage(res, 'No se pudo cargar el consumo de IA'));
        return res.json() as Promise<AiUsageReport>;
      })
      .then((data) => {
        if (!cancelled) setReport(data);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'No se pudo cargar el consumo de IA');
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  const saveProfile = async (row: AiUsageRow, field: 'estimatedDailyOrders' | 'declaredTableCount', raw: string) => {
    const value = raw.trim() === '' ? null : Number(raw);
    if (value !== null && (!Number.isInteger(value) || value < 0)) return setError('Escribe un número entero (0 o más) o déjalo vacío.');
    if (value === row[field]) return;
    setSavingId(row.restaurantId);
    try {
      const res = await fetch(`${API_URL}/admin/restaurants/${row.restaurantId}/profile`, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ [field]: value }),
      });
      if (!res.ok) throw new Error(await apiErrorMessage(res, 'No se pudo guardar el perfil'));
      // La proyección depende de los pedidos diarios: se recalcula en el backend
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar el perfil');
    } finally {
      setSavingId(null);
    }
  };

  const rate = report?.usdCopRate ?? 4000;
  const baseCost = report?.platformAvgCostPerOrderUsd ?? FALLBACK_COST_PER_ORDER_USD;
  const perOrder = costPerOrder.trim() === '' ? baseCost : Number(costPerOrder) || 0;
  const simulated = useMemo(() => perOrder * Math.max(0, dailyOrders) * 30, [perOrder, dailyOrders]);
  const baseMetaPrice = report?.metaMarketingMessageUsd ?? FALLBACK_META_MARKETING_USD;
  const perMessage = metaPrice.trim() === '' ? baseMetaPrice : Math.max(0, Number(metaPrice) || 0);
  const campaignsUsd = usesMetaApi ? perMessage * Math.max(0, campaignMessages) : 0;
  const totalUsd = simulated + campaignsUsd;

  const inputClass = 'h-10 w-20 rounded-lg border border-slate-700 bg-slate-950 px-2 text-center text-sm text-white outline-none focus:border-emerald-500';

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-white">Consumo IA y Costos</h1>
          <p className="text-sm text-slate-400">
            Gemini por restaurante: tokens y costo estimado con la tabla de tarifas del backend. TRM: {cop(rate)} por dólar.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          disabled={loading}
          className="flex min-h-11 items-center gap-2 rounded-lg border border-slate-700 px-3 text-sm text-slate-300 hover:text-white disabled:opacity-50"
        >
          {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />} Actualizar
        </button>
      </div>
      {error && <p role="alert" className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-300">{error}</p>}

      {report && (
        <section aria-label="Totales" className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {[
            { label: 'Mes actual', value: `${usd(report.totals.month.costUsd)} · ${cop(report.totals.month.costCop)}`, hint: `${report.totals.month.calls.toLocaleString('es-CO')} llamadas` },
            { label: 'Últimos 30 días', value: `${usd(report.totals.last30Days.costUsd)} · ${cop(report.totals.last30Days.costCop)}`, hint: `${tokens(report.totals.last30Days.totalTokens)} tokens · ${report.totals.orders30Days.toLocaleString('es-CO')} pedidos` },
            {
              label: 'Costo promedio por pedido',
              value: report.platformAvgCostPerOrderUsd === null ? '—' : `${usd(report.platformAvgCostPerOrderUsd)} · ${copSmall(report.platformAvgCostPerOrderUsd * rate)}`,
              hint: report.unattributed.calls ? `${report.unattributed.calls} llamadas sin restaurante (${usd(report.unattributed.costUsd)})` : 'Toda la plataforma',
            },
          ].map((card) => (
            <div key={card.label} className="rounded-xl border border-slate-800 bg-slate-900 p-4">
              <p className="text-xs text-slate-400">{card.label}</p>
              <p className="mt-1 text-lg font-bold text-white">{card.value}</p>
              <p className="text-xs text-slate-500">{card.hint}</p>
            </div>
          ))}
        </section>
      )}

      <section aria-label="Consumo por restaurante" className="overflow-hidden rounded-xl border border-slate-800 bg-slate-900">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[960px] text-left text-sm">
            <thead>
              <tr className="border-b border-slate-800 text-xs uppercase tracking-wider text-slate-500">
                <th className="px-4 py-3 font-medium">Restaurante</th>
                <th className="px-3 py-3 font-medium">Pedidos/día est.</th>
                <th className="px-3 py-3 font-medium">Mesas</th>
                <th className="px-3 py-3 text-right font-medium">Llamadas mes</th>
                <th className="px-3 py-3 text-right font-medium">Tokens mes (ent./sal.)</th>
                <th className="px-3 py-3 text-right font-medium">Costo mes</th>
                <th className="px-3 py-3 text-right font-medium">Costo/pedido</th>
                <th className="px-4 py-3 text-right font-medium">Proyección mensual</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {!report ? (
                <tr>
                  <td colSpan={8} className="px-4 py-8 text-center text-slate-500">
                    Cargando...
                  </td>
                </tr>
              ) : (
                report.rows.map((row) => (
                  <tr key={row.restaurantId}>
                    <td className="px-4 py-3">
                      <p className="font-semibold text-white">{row.name}</p>
                      <p className="text-xs text-slate-500">
                        /{row.slug} · {row.orders30Days} pedidos en 30 días
                      </p>
                    </td>
                    <td className="px-3 py-3">
                      <input
                        key={`d-${row.estimatedDailyOrders}`}
                        defaultValue={row.estimatedDailyOrders ?? ''}
                        onBlur={(e) => void saveProfile(row, 'estimatedDailyOrders', e.target.value)}
                        inputMode="numeric"
                        aria-label={`Pedidos diarios estimados de ${row.name}`}
                        disabled={savingId === row.restaurantId}
                        placeholder="—"
                        className={inputClass}
                      />
                    </td>
                    <td className="px-3 py-3">
                      <input
                        key={`t-${row.declaredTableCount}`}
                        defaultValue={row.declaredTableCount ?? ''}
                        onBlur={(e) => void saveProfile(row, 'declaredTableCount', e.target.value)}
                        inputMode="numeric"
                        aria-label={`Mesas declaradas de ${row.name}`}
                        disabled={savingId === row.restaurantId}
                        placeholder="—"
                        className={inputClass}
                      />
                      <span className="ml-2 text-xs text-slate-500">{row.activeTables} en sistema</span>
                    </td>
                    <td className="px-3 py-3 text-right font-mono text-slate-200">{row.month.calls.toLocaleString('es-CO')}</td>
                    <td className="px-3 py-3 text-right font-mono text-xs text-slate-300">
                      {tokens(row.month.promptTokens)} / {tokens(row.month.completionTokens)}
                    </td>
                    <td className="px-3 py-3 text-right">
                      <p className="font-semibold text-white">{usd(row.month.costUsd)}</p>
                      <p className="text-xs text-slate-500">{cop(row.month.costCop)}</p>
                    </td>
                    <td className="px-3 py-3 text-right text-xs text-slate-300">
                      {row.avgCostPerOrderUsd === null ? '—' : `${usd(row.avgCostPerOrderUsd)} · ${copSmall(row.avgCostPerOrderCop ?? 0)}`}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <p className="font-semibold text-emerald-300">{cop(row.projectedMonthlyCop)}</p>
                      <p className="text-xs text-slate-500">
                        {usd(row.projectedMonthlyUsd)} · {row.projectionBasis === 'ESTIMATED_DAILY_ORDERS' ? 'según pedidos/día' : 'últimos 30 días'}
                      </p>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section aria-label="Calculadora para cotizar" className="rounded-xl border border-slate-800 bg-slate-900 p-5">
        <div className="mb-4 flex items-center gap-2">
          <Calculator className="h-4 w-4 text-emerald-400" />
          <h2 className="text-sm font-semibold text-white">Calculadora rápida para cotizar</h2>
        </div>
        <div className="grid gap-4 sm:grid-cols-3 sm:items-end">
          <label className="block">
            <span className="mb-1 block text-xs text-slate-400">Pedidos diarios del cliente</span>
            <input
              type="number"
              min={0}
              value={dailyOrders}
              onChange={(e) => setDailyOrders(Math.max(0, Number(e.target.value) || 0))}
              className="h-11 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 text-sm text-white outline-none focus:border-emerald-500"
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs text-slate-400">Costo IA por pedido (USD)</span>
            <input
              type="number"
              min={0}
              step="0.0001"
              value={costPerOrder}
              onChange={(e) => setCostPerOrder(e.target.value)}
              placeholder={baseCost.toFixed(4)}
              className="h-11 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 text-sm text-white outline-none focus:border-emerald-500"
            />
          </label>
          <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5" aria-live="polite">
            <p className="text-xs text-emerald-200/80">Costo mensual estimado (30 días)</p>
            <p className="text-lg font-bold text-emerald-300">
              {cop(totalUsd * rate)} <span className="text-sm font-medium text-emerald-200/80">· {usd(totalUsd)}</span>
            </p>
            {usesMetaApi && (
              <p className="text-[11px] text-emerald-200/70">
                IA {cop(simulated * rate)} + campañas Meta {cop(campaignsUsd * rate)}
              </p>
            )}
          </div>
        </div>

        <div className="mt-4 rounded-lg border border-slate-800 bg-slate-950/60 p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-sm font-semibold text-white">Usa API Oficial de Meta (campañas)</p>
              <p className="text-xs text-slate-400">
                {usesMetaApi
                  ? 'Meta cobra cada mensaje de marketing enviado (campañas, promociones masivas).'
                  : 'Baileys / $0: con WhatsApp Web los mensajes no tienen costo por envío.'}
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={usesMetaApi}
              aria-label="Usa API Oficial de Meta (campañas)"
              onClick={() => setUsesMetaApi((v) => !v)}
              className={`relative inline-flex h-8 w-14 shrink-0 cursor-pointer items-center rounded-full border transition ${
                usesMetaApi ? 'border-emerald-400 bg-emerald-500' : 'border-slate-600 bg-slate-700'
              }`}
            >
              <span className={`inline-block h-6 w-6 rounded-full bg-white shadow transition-transform ${usesMetaApi ? 'translate-x-7' : 'translate-x-1'}`} />
            </button>
          </div>
          {usesMetaApi && (
            <div className="mt-4 grid gap-4 sm:grid-cols-3 sm:items-end">
              <label className="block">
                <span className="mb-1 block text-xs text-slate-400">Mensajes de marketing al mes</span>
                <input
                  type="number"
                  min={0}
                  value={campaignMessages}
                  onChange={(e) => setCampaignMessages(Math.max(0, Number(e.target.value) || 0))}
                  className="h-11 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 text-sm text-white outline-none focus:border-emerald-500"
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-xs text-slate-400">Tarifa Meta por mensaje (USD)</span>
                <input
                  type="number"
                  min={0}
                  step="0.0001"
                  value={metaPrice}
                  onChange={(e) => setMetaPrice(e.target.value)}
                  placeholder={baseMetaPrice.toFixed(4)}
                  className="h-11 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 text-sm text-white outline-none focus:border-emerald-500"
                />
              </label>
              <p className="text-xs text-slate-500">
                Campañas: {cop(campaignsUsd * rate)} · {usd(campaignsUsd)} al mes. Tarifa de referencia para Colombia; verifícala en la tabla vigente de Meta.
              </p>
            </div>
          )}
        </div>
        <p className="mt-3 text-xs text-slate-500">
          {report?.platformAvgCostPerOrderUsd !== null && report?.platformAvgCostPerOrderUsd !== undefined
            ? 'Por defecto usa el costo real promedio por pedido de la plataforma en los últimos 30 días.'
            : 'Aún no hay consumo real registrado: usa un valor de referencia. Ajústalo cuando haya datos.'}
        </p>
      </section>
    </div>
  );
}
