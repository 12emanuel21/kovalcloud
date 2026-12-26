'use client';

import { RefreshCw } from 'lucide-react';
import { formatTime } from '@/lib/admin/format';
import { useCommandCenter } from '@/components/admin/command-center/useCommandCenter';
import RadarPanel from '@/components/admin/command-center/RadarPanel';
import GlobalKpis from '@/components/admin/command-center/GlobalKpis';
import LeadsBanner from '@/components/admin/command-center/LeadsBanner';
import QuickLinks from '@/components/admin/command-center/QuickLinks';
import HealthTable from '@/components/admin/command-center/HealthTable';

/** SuperAdmin › Centro de Mando (solo monitoreo): Radar, KPIs, accesos rápidos y tabla de salud */
export default function CommandCenterPage() {
  const { data, error, refreshing, refresh } = useCommandCenter();

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-black tracking-tight text-white md:text-3xl">Centro de Mando</h1>
          <p className="mt-1 text-sm text-zinc-400">
            Toda la red KobePOS en vivo{data ? ` · actualizado ${formatTime(data.generatedAt)}` : ''}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {data && <LeadsBanner newLeadsCount={data.newLeadsCount} />}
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

      <RadarPanel radar={data?.radar} />
      <QuickLinks />
      {data && <GlobalKpis summary={data.summary} />}
      <HealthTable rows={data?.restaurants} />
    </div>
  );
}
