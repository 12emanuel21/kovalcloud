import Link from 'next/link';
import { Lock } from 'lucide-react';
import { FEATURE_LABELS, FEATURE_HINTS, type Feature } from '@/lib/plan-features';

/** Sección fuera del plan del local (entrada directa por URL): bloqueo amable, sin errores */
export function PlanLocked({ feature }: { feature: Feature }) {
  return (
    <section role="status" className="mx-auto max-w-lg rounded-2xl border border-slate-800 bg-slate-950 p-8 text-center">
      <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-slate-700 bg-slate-900 text-slate-400">
        <Lock className="h-5 w-5" />
      </span>
      <h2 className="mt-4 text-base font-semibold text-white">{FEATURE_LABELS[feature]} no está incluido en tu plan</h2>
      <p className="mt-1 text-sm text-slate-400">{FEATURE_HINTS[feature]}.</p>
      <p className="mt-3 text-sm text-slate-400">
        Escríbenos desde{' '}
        <Link href="/dashboard/support" className="font-medium text-emerald-400 hover:underline">
          Soporte
        </Link>{' '}
        para activarlo en tu cuenta KobePOS.
      </p>
    </section>
  );
}
