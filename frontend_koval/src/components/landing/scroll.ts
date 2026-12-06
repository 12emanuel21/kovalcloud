'use client';

import type { PlanInterest } from '@/lib/landing';

/** Evento con el que una tarjeta de plan preselecciona el interés en el formulario de demo */
export const PLAN_INTEREST_EVENT = 'kobepos:plan-interest';

/** Desplazamiento suave a una sección (respeta "reducir movimiento" del sistema) */
export function scrollToSection(id: string) {
  const el = document.getElementById(id);
  if (!el) return;
  const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  el.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
  // La URL refleja la sección (compartible) sin saltar de golpe
  history.replaceState(null, '', `${window.location.pathname}${window.location.search}#${id}`);
}

export function requestDemo(plan?: PlanInterest) {
  if (plan) window.dispatchEvent(new CustomEvent<PlanInterest>(PLAN_INTEREST_EVENT, { detail: plan }));
  scrollToSection('demo');
  // Foco en el primer campo para empezar a escribir (sin volver a desplazar la página)
  window.setTimeout(() => document.getElementById('lead-name')?.focus({ preventScroll: true }), 450);
}
