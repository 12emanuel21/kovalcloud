'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { MessageSquareQuote, Star } from 'lucide-react';

const API_URL = '/api';

interface FeedbackSummary {
  days: number;
  average: number | null;
  count: number;
  sent: number;
  responseRate: number | null;
  distribution: Array<{ rating: number; count: number }>;
  recent: Array<{ id: string; rating: number; comment: string | null; completedAt: string; customerFirstName: string | null }>;
}

function Stars({ value, size = 'h-4 w-4' }: { value: number; size?: string }) {
  return (
    <span className="inline-flex" aria-label={`${value} de 5 estrellas`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <Star key={n} className={`${size} ${n <= Math.round(value) ? 'fill-amber-400 text-amber-400' : 'text-slate-600'}`} aria-hidden />
      ))}
    </span>
  );
}

/** Satisfacción (últimos 30 días): promedio de estrellas, distribución y últimos comentarios */
export function SatisfactionPanel({ restaurantId, token, refreshKey }: { restaurantId: string; token: string | null; refreshKey: number }) {
  const [summary, setSummary] = useState<FeedbackSummary | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const currentToken = token || localStorage.getItem('koval_token');
    fetch(`${API_URL}/restaurants/${encodeURIComponent(restaurantId)}/feedback/summary?days=30`, {
      cache: 'no-store',
      headers: { Authorization: `Bearer ${currentToken}` },
    })
      .then((res) => (res.ok ? (res.json() as Promise<FeedbackSummary>) : Promise.reject(new Error(String(res.status)))))
      .then((data) => {
        if (!cancelled) {
          setSummary(data);
          setError(false);
        }
      })
      .catch(() => {
        if (!cancelled) setError(true);
      });
    return () => {
      cancelled = true;
    };
  }, [restaurantId, token, refreshKey]);

  if (error && !summary) return null;
  const max = Math.max(1, ...(summary?.distribution.map((d) => d.count) ?? [1]));

  return (
    <section aria-label="Satisfacción de clientes" className="overflow-hidden rounded-xl border border-slate-800 bg-slate-950">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 px-5 py-4">
        <div>
          <h2 className="text-sm font-semibold text-white">Satisfacción de clientes</h2>
          <p className="text-xs text-slate-500">Encuestas de domicilios · últimos 30 días</p>
        </div>
        <Link href="/dashboard/settings?tab=repartidores" className="text-xs font-medium text-emerald-400 hover:text-emerald-300">
          Configurar encuesta
        </Link>
      </div>
      {!summary ? (
        <div className="h-28 animate-pulse bg-slate-900/40" />
      ) : summary.count === 0 ? (
        <p className="px-5 py-8 text-center text-sm text-slate-500">
          Aún no hay calificaciones. Activa la encuesta y habilítala en tus domiciliarios para empezar a recibirlas.
        </p>
      ) : (
        <div className="grid gap-6 p-5 md:grid-cols-[minmax(0,15rem)_1fr]">
          <div className="space-y-3">
            <div className="flex items-end gap-3">
              <p className="text-4xl font-black tabular-nums text-white">{summary.average?.toFixed(1)}</p>
              <div className="pb-1">
                <Stars value={summary.average ?? 0} />
                <p className="text-xs text-slate-500">
                  {summary.count} {summary.count === 1 ? 'calificación' : 'calificaciones'}
                  {summary.responseRate !== null ? ` · ${summary.responseRate}% respondió` : ''}
                </p>
              </div>
            </div>
            <ul className="space-y-1" aria-label="Distribución de estrellas">
              {[...summary.distribution].reverse().map((row) => (
                <li key={row.rating} className="flex items-center gap-2 text-xs text-slate-400">
                  <span className="w-3 tabular-nums">{row.rating}</span>
                  <Star className="h-3 w-3 fill-amber-400 text-amber-400" aria-hidden />
                  <span className="h-2 flex-1 overflow-hidden rounded-full bg-slate-800">
                    <span className="block h-full rounded-full bg-amber-400" style={{ width: `${(row.count / max) * 100}%` }} />
                  </span>
                  <span className="w-6 text-right tabular-nums">{row.count}</span>
                </li>
              ))}
            </ul>
          </div>
          <div>
            <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-slate-300">
              <MessageSquareQuote className="h-3.5 w-3.5" /> Últimos comentarios
            </p>
            {summary.recent.some((r) => r.comment) ? (
              <ul className="space-y-2">
                {summary.recent
                  .filter((r) => r.comment)
                  .slice(0, 5)
                  .map((row) => (
                    <li key={row.id} className="rounded-lg border border-slate-800 bg-slate-900/50 px-3 py-2">
                      <div className="flex items-center justify-between gap-2">
                        <Stars value={row.rating} size="h-3 w-3" />
                        <span className="text-[11px] text-slate-500">
                          {row.customerFirstName ?? 'Cliente'} · {new Date(row.completedAt).toLocaleDateString('es-CO', { day: 'numeric', month: 'short' })}
                        </span>
                      </div>
                      <p className="mt-1 text-sm text-slate-200">“{row.comment}”</p>
                    </li>
                  ))}
              </ul>
            ) : (
              <p className="text-sm text-slate-500">Las calificaciones llegaron sin comentarios.</p>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
