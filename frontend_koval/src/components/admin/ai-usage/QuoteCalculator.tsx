'use client';

import React, { useMemo, useState } from 'react';
import { Calculator } from 'lucide-react';
import { cop, usd } from '@/lib/admin/format';
import type { AiUsageReport } from './useAiUsage';

/** Respaldo sin datos reales: ~3 llamadas por pedido de ~3.000 tokens con gemini-2.5-flash */
const FALLBACK_COST_PER_ORDER_USD = 0.004;
/** Respaldo de la tarifa de Meta por mensaje de marketing a Colombia si el backend no la envía */
const FALLBACK_META_MARKETING_USD = 0.0125;

const inputClass = 'h-11 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 text-sm text-white outline-none focus:border-violet-500';

/** Simulador para cotizar: no refleja gasto real, por eso va en una tarjeta aparte y claramente marcada */
export default function QuoteCalculator({ report }: { report: AiUsageReport | null }) {
  const [dailyOrders, setDailyOrders] = useState(30);
  const [costPerOrder, setCostPerOrder] = useState('');
  // Campañas: con Baileys (WhatsApp Web) los envíos no cuestan; con la API oficial de Meta, por mensaje
  const [usesMetaApi, setUsesMetaApi] = useState(false);
  const [campaignMessages, setCampaignMessages] = useState(1000);
  const [metaPrice, setMetaPrice] = useState('');

  const rate = report?.usdCopRate ?? 4000;
  const baseCost = report?.platformAvgCostPerOrderUsd ?? FALLBACK_COST_PER_ORDER_USD;
  const perOrder = costPerOrder.trim() === '' ? baseCost : Number(costPerOrder) || 0;
  const simulated = useMemo(() => perOrder * Math.max(0, dailyOrders) * 30, [perOrder, dailyOrders]);
  const baseMetaPrice = report?.metaMarketingMessageUsd ?? FALLBACK_META_MARKETING_USD;
  const perMessage = metaPrice.trim() === '' ? baseMetaPrice : Math.max(0, Number(metaPrice) || 0);
  const campaignsUsd = usesMetaApi ? perMessage * Math.max(0, campaignMessages) : 0;
  const totalUsd = simulated + campaignsUsd;
  const hasRealCost = report?.platformAvgCostPerOrderUsd !== null && report?.platformAvgCostPerOrderUsd !== undefined;

  return (
    <section aria-label="Simulador para cotizar" className="rounded-xl border-2 border-dashed border-violet-500/40 bg-violet-500/5 p-5">
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Calculator className="h-4 w-4 text-violet-300" aria-hidden />
        <h2 className="text-sm font-semibold text-white">Simulador para cotizar (no es gasto real)</h2>
        <span className="rounded-full border border-violet-500/40 bg-violet-500/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-violet-300">Simulación</span>
      </div>
      <div className="grid gap-4 sm:grid-cols-3 sm:items-end">
        <label className="block">
          <span className="mb-1 block text-xs text-zinc-400">Pedidos diarios del cliente</span>
          <input type="number" min={0} value={dailyOrders} onChange={(e) => setDailyOrders(Math.max(0, Number(e.target.value) || 0))} className={inputClass} />
        </label>
        <label className="block">
          <span className="mb-1 block text-xs text-zinc-400">Costo IA por pedido (USD)</span>
          <input type="number" min={0} step="0.0001" value={costPerOrder} onChange={(e) => setCostPerOrder(e.target.value)} placeholder={baseCost.toFixed(4)} className={inputClass} />
        </label>
        <div className="rounded-lg border border-violet-500/30 bg-violet-500/10 px-4 py-2.5" aria-live="polite">
          <p className="text-xs text-zinc-400">Costo mensual simulado (30 días)</p>
          <p className="text-lg font-bold text-violet-300">
            {cop(totalUsd * rate)} <span className="text-sm font-medium text-zinc-400">· {usd(totalUsd)}</span>
          </p>
          {usesMetaApi && (
            <p className="text-[11px] text-zinc-400">
              IA {cop(simulated * rate)} + campañas Meta {cop(campaignsUsd * rate)}
            </p>
          )}
        </div>
      </div>

      <div className="mt-4 rounded-lg border border-zinc-800 bg-zinc-950/60 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-sm font-semibold text-white">Usa API Oficial de Meta (campañas)</p>
            <p className="text-xs text-zinc-400">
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
            className={`relative inline-flex h-8 w-14 shrink-0 cursor-pointer items-center rounded-full border transition ${usesMetaApi ? 'border-emerald-400 bg-emerald-500' : 'border-zinc-600 bg-zinc-700'}`}
          >
            <span className={`inline-block h-6 w-6 rounded-full bg-white shadow transition-transform ${usesMetaApi ? 'translate-x-7' : 'translate-x-1'}`} />
          </button>
        </div>
        {usesMetaApi && (
          <div className="mt-4 grid gap-4 sm:grid-cols-3 sm:items-end">
            <label className="block">
              <span className="mb-1 block text-xs text-zinc-400">Mensajes de marketing al mes</span>
              <input type="number" min={0} value={campaignMessages} onChange={(e) => setCampaignMessages(Math.max(0, Number(e.target.value) || 0))} className={inputClass} />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs text-zinc-400">Tarifa Meta por mensaje (USD)</span>
              <input type="number" min={0} step="0.0001" value={metaPrice} onChange={(e) => setMetaPrice(e.target.value)} placeholder={baseMetaPrice.toFixed(4)} className={inputClass} />
            </label>
            <p className="text-xs text-zinc-500">
              Campañas: {cop(campaignsUsd * rate)} · {usd(campaignsUsd)} al mes. Tarifa de referencia para Colombia; verifícala en la tabla vigente de Meta.
            </p>
          </div>
        )}
      </div>
      <p className="mt-3 text-xs text-zinc-500">
        {hasRealCost
          ? 'Por defecto usa el costo real promedio por pedido de la plataforma en los últimos 30 días.'
          : 'Aún no hay consumo real registrado: usa un valor de referencia. Ajústalo cuando haya datos.'}
      </p>
    </section>
  );
}
