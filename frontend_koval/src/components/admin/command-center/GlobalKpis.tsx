import { cop, usd } from '@/lib/admin/format';
import type { CommandCenter } from '../types';

function Kpi({ label, value, hint }: { label: string; value: string; hint: string }) {
  return (
    <div className="rounded-2xl border border-zinc-800 bg-zinc-900 p-4">
      <p className="text-xs text-zinc-400">{label}</p>
      <p className="mt-1 text-2xl font-black tabular-nums text-white">{value}</p>
      <p className="text-xs text-zinc-500">{hint}</p>
    </div>
  );
}

/** KPIs globales de toda la red */
export default function GlobalKpis({ summary }: { summary: CommandCenter['summary'] }) {
  const { restaurants } = summary;
  return (
    <section aria-label="KPIs globales" className="grid grid-cols-2 gap-3 xl:grid-cols-4">
      <Kpi
        label="Restaurantes activos"
        value={`${restaurants.active}`}
        hint={`de ${restaurants.total}${restaurants.suspended ? ` · ${restaurants.suspended} suspendidos` : ''}`}
      />
      <Kpi label="Pedidos hoy (toda la red)" value={summary.ordersToday.toLocaleString('es-CO')} hint={`${cop(summary.salesToday)} en ventas`} />
      <Kpi label="Pedidos del mes" value={summary.ordersMonth.toLocaleString('es-CO')} hint={`${cop(summary.salesMonth)} en ventas`} />
      <Kpi
        label="Gasto IA del mes"
        value={cop(summary.aiCostMonth.cop)}
        hint={`${usd(summary.aiCostMonth.usd)} · proyección ${cop(summary.aiProjectionMonth.cop)}`}
      />
    </section>
  );
}
