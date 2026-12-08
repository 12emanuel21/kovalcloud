'use client';

import { ArrowRight, PlayCircle } from 'lucide-react';
import { requestDemo, scrollToSection } from './scroll';

/** Botones del hero: demo (lleva al formulario) y "Ver cómo funciona" */
export function HeroCtas() {
  return (
    <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
      <a
        href="#demo"
        onClick={(event) => {
          event.preventDefault();
          requestDemo();
        }}
        className="inline-flex min-h-14 items-center justify-center gap-2 whitespace-nowrap rounded-2xl bg-emerald-600 px-6 text-base font-bold sm:text-lg lg:px-5 lg:text-base xl:px-6 text-white shadow-xl shadow-emerald-600/25 transition hover:-translate-y-0.5 hover:bg-emerald-500"
      >
        Solicitar demostración gratis <ArrowRight className="h-5 w-5" aria-hidden />
      </a>
      <a
        href="#como-funciona"
        onClick={(event) => {
          event.preventDefault();
          scrollToSection('como-funciona');
        }}
        className="inline-flex min-h-14 items-center justify-center gap-2 whitespace-nowrap rounded-2xl border border-slate-300 bg-white px-6 text-base font-bold sm:text-lg lg:px-5 lg:text-base xl:px-6 text-slate-800 shadow-sm transition hover:border-slate-400 hover:bg-slate-50"
      >
        <PlayCircle className="h-5 w-5 text-emerald-600" aria-hidden /> Ver cómo funciona
      </a>
    </div>
  );
}
