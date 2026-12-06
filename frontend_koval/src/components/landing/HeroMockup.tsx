import { CheckCheck, ShieldCheck, TrendingUp } from 'lucide-react';

/**
 * Ilustración del hero: un celular con la conversación del asistente y dos tarjetas flotantes del panel.
 * Datos de ejemplo (no son de ningún cliente real).
 */
export function HeroMockup() {
  return (
    <div className="relative mx-auto w-full max-w-[420px] lg:max-w-none" aria-hidden>
      <div className="absolute -inset-6 -z-10 rounded-[3rem] bg-gradient-to-tr from-emerald-200/60 via-emerald-100/40 to-transparent blur-2xl" />

      {/* Celular. Las tarjetas flotantes se anclan a sus bordes sobre zonas sin texto del chat;
          entre lg y xl la columna es angosta y se ocultan */}
      <div className="relative mx-auto w-[290px] sm:w-[310px]">
        <div className="rounded-[2.6rem] border-[10px] border-slate-900 bg-slate-900 shadow-2xl shadow-slate-900/30">
          <div className="overflow-hidden rounded-[2rem] bg-[#efeae2]">
            <div className="flex items-center gap-2.5 bg-emerald-700 px-4 pb-3 pt-5 text-white">
              <span className="flex h-8 w-8 items-center justify-center rounded-full bg-white/20 text-sm font-black">K</span>
              <div className="leading-tight">
                <p className="text-sm font-semibold">Tu restaurante</p>
                <p className="text-[11px] text-emerald-100">en línea · responde al instante</p>
              </div>
            </div>
            <div className="space-y-2 px-3 py-4 text-[12.5px] leading-snug text-slate-800">
              <Bubble side="in">¡Hola! ¿Qué salchipapas tienen? 🍟</Bubble>
              <Bubble side="out">
                ¡Claro que sí! 😋 Estas son nuestras opciones:
                <span className="mt-1 block">• Salchipapa Clásica — $14.000</span>
                <span className="block">• Salchi Mixta — $23.000</span>
                <span className="block">• Salchi Especial — $38.000</span>
              </Bubble>
              <Bubble side="in">Una Salchi Mixta a domicilio, por favor</Bubble>
              <Bubble side="out">
                ¡Listo! Te dejo el resumen 📝
                <span className="mt-1 block">1x Salchi Mixta — $23.000</span>
                <span className="block font-semibold">¿Confirmas tu pedido?</span>
              </Bubble>
              <Bubble side="in">Confirmo ✅</Bubble>
            </div>
          </div>
        </div>

        {/* Tarjeta: pedido esperando aprobación de caja */}
        <div className="absolute right-[calc(100%-40px)] top-[150px] hidden w-48 rounded-2xl border border-slate-200 bg-white p-3 shadow-xl shadow-slate-900/10 md:block lg:hidden xl:block">
          <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-amber-600">
            <ShieldCheck className="h-3.5 w-3.5" /> Por aprobar
          </p>
          <p className="mt-1 text-sm font-bold text-slate-900">Pedido #24 · Domicilio</p>
          <p className="text-xs text-slate-500">Comprobante · $23.000</p>
          <div className="mt-2 flex gap-1.5">
            <span className="rounded-lg bg-emerald-600 px-2 py-1 text-[11px] font-bold text-white">Aprobar</span>
            <span className="rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-semibold text-slate-600">Domicilio $5.000</span>
          </div>
        </div>

        {/* Tarjeta: ventas del día */}
        <div className="absolute left-[calc(100%-40px)] top-5 hidden w-48 rounded-2xl border border-slate-200 bg-white p-3 shadow-xl shadow-slate-900/10 md:block lg:hidden xl:block">
          <p className="text-[11px] font-semibold text-slate-500">Ventas de hoy</p>
          <p className="text-xl font-black tracking-tight text-slate-900">$1.284.000</p>
          <p className="mt-0.5 flex items-center gap-1 text-xs font-semibold text-emerald-600">
            <TrendingUp className="h-3.5 w-3.5" /> 56 pedidos hoy
          </p>
        </div>
      </div>
    </div>
  );
}

function Bubble({ side, children }: { side: 'in' | 'out'; children: React.ReactNode }) {
  return side === 'in' ? (
    <div className="max-w-[82%] rounded-2xl rounded-tl-sm bg-white px-3 py-2 shadow-sm">{children}</div>
  ) : (
    <div className="ml-auto max-w-[86%] rounded-2xl rounded-tr-sm bg-[#d9fdd3] px-3 py-2 shadow-sm">
      {children}
      <CheckCheck className="ml-auto mt-0.5 h-3.5 w-3.5 text-sky-500" />
    </div>
  );
}
