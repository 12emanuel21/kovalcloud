'use client';

import React, { useEffect, useState } from 'react';
import { Receipt, TrendingDown, TrendingUp, Wallet } from 'lucide-react';

const API_URL = typeof window !== 'undefined' ? '/api' : 'http://koval_backend:4000';
const RANGES = [7, 30, 90] as const;

interface ProductSales {
  menuItemId: string;
  name: string;
  unitsSold: number;
  revenue: number;
}

/** GET /orders/metrics?days= */
export interface SalesMetrics {
  range: { days: number; from: string; to: string };
  totalOrders: number;
  totalSales: number;
  averageTicket: number;
  averageDailyOrders: number;
  averageDailySales: number;
  topSellingProducts: ProductSales[];
  leastSellingProducts: ProductSales[];
}

const currency = new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 0 });

function ProductList({ title, icon: Icon, products, empty, tone }: {
  title: string;
  icon: typeof TrendingUp;
  products: ProductSales[];
  empty: string;
  tone: 'emerald' | 'amber';
}) {
  return (
    <div className="rounded-xl border border-slate-800 bg-slate-950">
      <div className="flex items-center gap-2 border-b border-slate-800 px-5 py-3.5">
        <Icon className={`h-4 w-4 ${tone === 'emerald' ? 'text-emerald-400' : 'text-amber-400'}`} />
        <h3 className="text-sm font-semibold text-white">{title}</h3>
      </div>
      {products.length === 0 ? (
        <p className="px-5 py-6 text-center text-xs text-slate-500">{empty}</p>
      ) : (
        <ol className="divide-y divide-slate-800/70">
          {products.map((product, index) => (
            <li key={product.menuItemId} className="flex items-center justify-between gap-3 px-5 py-2.5 text-sm">
              <span className="flex min-w-0 items-center gap-2.5">
                <span className="w-4 shrink-0 text-xs font-mono text-slate-500">{index + 1}</span>
                <span className="truncate text-slate-200">{product.name}</span>
              </span>
              <span className="shrink-0 text-right">
                <span className="block text-xs font-semibold text-slate-200">
                  {product.unitsSold} {product.unitsSold === 1 ? 'unidad' : 'unidades'}
                </span>
                <span className="block text-[11px] text-slate-500">{currency.format(product.revenue)}</span>
              </span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

function Stat({ label, value, hint, icon: Icon }: { label: string; value: string; hint: string; icon: typeof Receipt }) {
  return (
    <div className="rounded-xl border border-slate-800 bg-slate-950 p-5">
      <div className="flex items-start justify-between gap-3">
        <p className="text-sm font-medium text-slate-400">{label}</p>
        <span className="flex h-9 w-9 items-center justify-center rounded-lg border border-blue-500/20 bg-blue-500/10 text-blue-400">
          <Icon className="h-[18px] w-[18px]" />
        </span>
      </div>
      <p className="mt-3 truncate text-2xl font-bold tracking-tight text-white">{value}</p>
      <p className="mt-1 text-xs text-slate-500">{hint}</p>
    </div>
  );
}

/**
 * Ventas del rango elegido (7, 30 o 90 días): ticket promedio, promedio diario y los productos más y
 * menos vendidos (estos incluyen los que no se vendieron). refreshKey: el dashboard lo sube al refrescar.
 */
export function SalesMetricsPanel({ restaurantId, token, refreshKey }: { restaurantId: string; token: string | null; refreshKey: number }) {
  const [days, setDays] = useState<(typeof RANGES)[number]>(7);
  const [metrics, setMetrics] = useState<SalesMetrics | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!restaurantId) return;
    let cancelled = false;
    const currentToken = token || localStorage.getItem('koval_token');
    fetch(`${API_URL}/orders/metrics?restaurantId=${encodeURIComponent(restaurantId)}&days=${days}`, {
      cache: 'no-store',
      headers: { Authorization: `Bearer ${currentToken}` },
    })
      .then((res) => {
        if (!res.ok) throw new Error(`No se pudieron cargar las métricas (${res.status})`);
        return res.json() as Promise<SalesMetrics>;
      })
      .then((data) => {
        if (cancelled) return;
        setMetrics(data);
        setError(null);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'No se pudieron cargar las métricas');
      });
    return () => {
      cancelled = true;
    };
  }, [restaurantId, token, days, refreshKey]);

  const rangeLabel = `últimos ${days} días`;

  return (
    <section aria-label="Ventas del periodo" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-white">Ventas del periodo</h2>
          <p className="text-xs text-slate-500">Sin pedidos cancelados · {rangeLabel}</p>
        </div>
        <div role="group" aria-label="Rango de días" className="flex gap-1.5">
          {RANGES.map((value) => (
            <button
              key={value}
              type="button"
              onClick={() => setDays(value)}
              aria-pressed={days === value}
              className={`min-h-9 rounded-full border px-3 text-xs font-semibold transition ${
                days === value
                  ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-400'
                  : 'border-slate-800 bg-slate-900 text-slate-400 hover:border-slate-600 hover:text-slate-200'
              }`}
            >
              {value} días
            </button>
          ))}
        </div>
      </div>

      {error && <p className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-400">{error}</p>}

      {!metrics ? (
        !error && <div className="h-40 animate-pulse rounded-xl border border-slate-800 bg-slate-950" />
      ) : (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Stat
              label="Ticket promedio"
              value={currency.format(metrics.averageTicket)}
              hint={`${metrics.totalOrders} ${metrics.totalOrders === 1 ? 'pedido' : 'pedidos'} en los ${rangeLabel}`}
              icon={Receipt}
            />
            <Stat
              label="Promedio diario de ventas"
              value={currency.format(metrics.averageDailySales)}
              hint={`${metrics.averageDailyOrders.toLocaleString('es-CO')} pedidos por día · ${currency.format(metrics.totalSales)} en total`}
              icon={Wallet}
            />
          </div>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <ProductList
              title="Más vendidos"
              icon={TrendingUp}
              tone="emerald"
              products={metrics.topSellingProducts}
              empty="Aún no hay ventas en este periodo."
            />
            <ProductList
              title="Menos vendidos"
              icon={TrendingDown}
              tone="amber"
              products={metrics.leastSellingProducts}
              empty="No hay productos activos en la carta."
            />
          </div>
        </>
      )}
    </section>
  );
}
