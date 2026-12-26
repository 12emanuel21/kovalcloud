'use client';

import React from 'react';
import { Loader2, RefreshCw } from 'lucide-react';
import { cop, copSmall, tokens, usd } from '@/lib/admin/format';
import { useAiUsage } from '@/components/admin/ai-usage/useAiUsage';
import AiUsageTable from '@/components/admin/ai-usage/AiUsageTable';
import QuoteCalculator from '@/components/admin/ai-usage/QuoteCalculator';

/** SuperAdmin › Consumo IA y Costos: tokens y costo real estimado por restaurante + simulador para cotizar */
export default function AiUsagePage() {
  const { report, error, loading, load } = useAiUsage();
  const rate = report?.usdCopRate ?? 4000;

  const cards = report && [
    { label: 'Mes actual', value: `${usd(report.totals.month.costUsd)} · ${cop(report.totals.month.costCop)}`, hint: `${report.totals.month.calls.toLocaleString('es-CO')} llamadas` },
    {
      label: 'Últimos 30 días',
      value: `${usd(report.totals.last30Days.costUsd)} · ${cop(report.totals.last30Days.costCop)}`,
      hint: `${tokens(report.totals.last30Days.totalTokens)} tokens · ${report.totals.orders30Days.toLocaleString('es-CO')} pedidos`,
    },
    {
      label: 'Costo promedio por pedido',
      value: report.platformAvgCostPerOrderUsd === null ? '—' : `${usd(report.platformAvgCostPerOrderUsd)} · ${copSmall(report.platformAvgCostPerOrderUsd * rate)}`,
      hint: report.unattributed.calls ? `${report.unattributed.calls} llamadas sin restaurante (${usd(report.unattributed.costUsd)})` : 'Toda la plataforma',
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-white">Consumo IA y Costos</h1>
          <p className="text-sm text-zinc-400">Gemini por restaurante: tokens y costo estimado con la tabla de tarifas del backend. TRM: {cop(rate)} por dólar.</p>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          disabled={loading}
          className="flex min-h-11 items-center gap-2 rounded-lg border border-zinc-700 px-3 text-sm text-zinc-300 hover:text-white disabled:opacity-50"
        >
          {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />} Actualizar
        </button>
      </div>
      {error && (
        <p role="alert" className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-300">
          {error}
        </p>
      )}

      {cards && (
        <section aria-label="Totales" className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {cards.map((card) => (
            <div key={card.label} className="rounded-xl border border-zinc-800 bg-zinc-900 p-4">
              <p className="text-xs text-zinc-400">{card.label}</p>
              <p className="mt-1 text-lg font-bold text-white">{card.value}</p>
              <p className="text-xs text-zinc-500">{card.hint}</p>
            </div>
          ))}
        </section>
      )}

      <AiUsageTable report={report} />
      <QuoteCalculator report={report} />
    </div>
  );
}
