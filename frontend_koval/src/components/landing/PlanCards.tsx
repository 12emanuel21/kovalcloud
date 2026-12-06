'use client';

import { Check, Sparkles } from 'lucide-react';
import type { PlanInterest } from '@/lib/landing';
import { requestDemo } from './scroll';

const PLANS: Array<{ id: PlanInterest; name: string; pitch: string; features: string[]; recommended?: boolean }> = [
  {
    id: 'PLUS',
    name: 'Plan Plus',
    pitch: 'Para empezar a vender por WhatsApp con orden desde el primer día.',
    features: [
      'Asistente de WhatsApp que atiende y toma pedidos',
      'Carta digital con tus platos y precios',
      'Tablero de pedidos en tiempo real',
      'Domicilios con valor exacto por zona',
      'Promociones gancho',
      'Comandas impresas y comprobantes PDF',
      '1 sede',
    ],
  },
  {
    id: 'PRO',
    name: 'Plan Pro',
    pitch: 'Para restaurantes que quieren crecer sin perder el control.',
    recommended: true,
    features: [
      'Todo lo del Plan Plus',
      'Varias sedes y monitor de cocina',
      'Control de stock diario por plato',
      'Reservas por mesa con adelanto',
      'Encuestas de satisfacción',
      'Reportes y analítica avanzada',
    ],
  },
];

/** Planes Plus y Pro: "Cotizar" lleva al formulario con el plan ya elegido */
export function PlanCards() {
  return (
    <div className="mx-auto grid max-w-4xl gap-5 md:grid-cols-2">
      {PLANS.map((plan) => {
        const pro = plan.recommended;
        return (
          <article
            key={plan.id}
            aria-labelledby={`plan-${plan.id}`}
            className={`relative flex flex-col rounded-3xl p-7 sm:p-8 ${
              pro
                ? 'bg-slate-900 text-white shadow-2xl shadow-emerald-900/20 ring-2 ring-emerald-500'
                : 'border border-slate-200 bg-white text-slate-900 shadow-sm'
            }`}
          >
            {pro && (
              <span className="absolute -top-3.5 left-7 inline-flex items-center gap-1 rounded-full bg-emerald-500 px-3 py-1 text-xs font-bold text-white shadow-md">
                <Sparkles className="h-3.5 w-3.5" aria-hidden /> Recomendado
              </span>
            )}
            <h3 id={`plan-${plan.id}`} className="text-2xl font-black tracking-tight">
              {plan.name}
            </h3>
            <p className={`mt-2 text-sm leading-relaxed ${pro ? 'text-slate-300' : 'text-slate-600'}`}>{plan.pitch}</p>
            <p className={`mt-5 text-sm font-semibold ${pro ? 'text-emerald-300' : 'text-emerald-700'}`}>Precio según tu operación</p>
            <ul className="mt-5 flex-1 space-y-3">
              {plan.features.map((feature) => (
                <li key={feature} className="flex items-start gap-3 text-[15px] leading-snug">
                  <span
                    className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full ${pro ? 'bg-emerald-500/20 text-emerald-300' : 'bg-emerald-50 text-emerald-600'}`}
                  >
                    <Check className="h-3.5 w-3.5" aria-hidden strokeWidth={3} />
                  </span>
                  <span className={pro ? 'text-slate-100' : 'text-slate-700'}>{feature}</span>
                </li>
              ))}
            </ul>
            <button
              type="button"
              onClick={() => requestDemo(plan.id)}
              className={`mt-8 min-h-12 rounded-2xl px-5 text-base font-bold transition ${
                pro
                  ? 'bg-emerald-500 text-white shadow-lg shadow-emerald-500/30 hover:bg-emerald-400'
                  : 'border-2 border-slate-900 text-slate-900 hover:bg-slate-900 hover:text-white'
              }`}
            >
              Cotizar {plan.name}
            </button>
          </article>
        );
      })}
    </div>
  );
}
