import React from 'react';
import Link from 'next/link';
import { Pencil } from 'lucide-react';
import { cop, copSmall, tokens, usd } from '@/lib/admin/format';
import type { AiUsageReport } from './useAiUsage';

/** Consumo real de IA por restaurante (solo lectura; el perfil comercial se edita en Restaurantes) */
export default function AiUsageTable({ report }: { report: AiUsageReport | null }) {
  return (
    <section aria-label="Consumo por restaurante" className="overflow-hidden rounded-xl border border-zinc-800 bg-zinc-900">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[960px] text-left text-sm">
          <thead>
            <tr className="border-b border-zinc-800 text-xs uppercase tracking-wider text-zinc-500">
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
          <tbody className="divide-y divide-zinc-800/70">
            {!report ? (
              <tr>
                <td colSpan={8} className="px-4 py-8 text-center text-zinc-500">
                  Cargando...
                </td>
              </tr>
            ) : (
              report.rows.map((row) => (
                <tr key={row.restaurantId}>
                  <td className="px-4 py-3">
                    <p className="font-semibold text-white">{row.name}</p>
                    <p className="text-xs text-zinc-500">
                      /{row.slug} · {row.orders30Days} pedidos en 30 días
                    </p>
                    <Link
                      href={`/admin/restaurants?id=${encodeURIComponent(row.restaurantId)}`}
                      className="mt-1 inline-flex min-h-10 items-center gap-1 text-xs font-semibold text-violet-300 hover:underline"
                    >
                      <Pencil className="h-3 w-3" aria-hidden /> Editar en Restaurantes
                    </Link>
                  </td>
                  <td className="px-3 py-3 tabular-nums text-zinc-200">{row.estimatedDailyOrders ?? '—'}</td>
                  <td className="px-3 py-3 tabular-nums text-zinc-200">
                    {row.declaredTableCount ?? '—'}
                    <span className="ml-2 text-xs text-zinc-500">{row.activeTables} en sistema</span>
                  </td>
                  <td className="px-3 py-3 text-right font-mono text-zinc-200">{row.month.calls.toLocaleString('es-CO')}</td>
                  <td className="px-3 py-3 text-right font-mono text-xs text-zinc-300">
                    {tokens(row.month.promptTokens)} / {tokens(row.month.completionTokens)}
                  </td>
                  <td className="px-3 py-3 text-right">
                    <p className="font-semibold text-white">{usd(row.month.costUsd)}</p>
                    <p className="text-xs text-zinc-500">{cop(row.month.costCop)}</p>
                  </td>
                  <td className="px-3 py-3 text-right text-xs text-zinc-300">
                    {row.avgCostPerOrderUsd === null ? '—' : `${usd(row.avgCostPerOrderUsd)} · ${copSmall(row.avgCostPerOrderCop ?? 0)}`}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <p className="font-semibold text-emerald-300">{cop(row.projectedMonthlyCop)}</p>
                    <p className="text-xs text-zinc-500">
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
  );
}
