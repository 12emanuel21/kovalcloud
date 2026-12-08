import { CheckCheck, QrCode, ShieldCheck, TrendingUp } from 'lucide-react';

/**
 * Ilustración del hero: el chat de WhatsApp en un celular y tarjetas del panel (caja, mesa por QR, ventas).
 * Datos de ejemplo (no son de ningún cliente real).
 *
 * Con espacio (md y xl en adelante) las tarjetas flotan ancladas a los bordes del celular, sobre zonas
 * del chat sin texto. En móvil y entre lg y xl (columna angosta) van debajo del celular, sin solaparse.
 */
export function HeroMockup() {
  return (
    <div className="relative mx-auto w-full max-w-[420px] lg:max-w-none" aria-hidden>
      <div className="absolute -inset-6 -z-10 rounded-[3rem] bg-gradient-to-tr from-emerald-200/60 via-emerald-100/40 to-transparent blur-2xl" />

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

        {/* Flotantes */}
        <ApproveCard className="absolute right-[calc(100%-44px)] top-[150px] hidden w-52 md:block lg:hidden xl:block" />
        <SalesCard className="absolute left-[calc(100%-44px)] top-5 hidden w-48 md:block lg:hidden xl:block" />
        <QrTableCard className="absolute -bottom-7 left-[calc(100%-56px)] hidden w-56 md:block lg:hidden xl:block" />
      </div>

      {/* Debajo del celular cuando no hay espacio a los lados */}
      <div className="mx-auto mt-6 grid max-w-[420px] gap-3 sm:grid-cols-2 md:hidden lg:grid xl:hidden">
        <ApproveCard />
        <QrTableCard />
      </div>
    </div>
  );
}

const cardClass = 'rounded-2xl border border-slate-200 bg-white p-3 shadow-xl shadow-slate-900/10';

/** Pedido esperando a la caja: comprobante + valor del domicilio antes de pasar a cocina */
function ApproveCard({ className = '' }: { className?: string }) {
  return (
    <div className={`${cardClass} ${className}`}>
      <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-amber-600">
        <ShieldCheck className="h-3.5 w-3.5 shrink-0" /> Por aprobar
      </p>
      <p className="mt-1 text-sm font-bold text-slate-900">Pedido #24 · Domicilio</p>
      <p className="text-xs text-slate-500">Comprobante recibido · $23.000</p>
      <div className="mt-2.5 flex items-center gap-1.5">
        <span className="inline-flex h-8 items-center justify-center rounded-lg bg-emerald-600 px-3 text-xs font-bold text-white">Aprobar</span>
        <span className="inline-flex h-8 items-center justify-center whitespace-nowrap rounded-lg border border-slate-200 px-2 text-xs font-semibold text-slate-600">
          Domicilio $5.000
        </span>
      </div>
    </div>
  );
}

/** Pedido hecho desde la mesa escaneando el QR */
function QrTableCard({ className = '' }: { className?: string }) {
  return (
    <div className={`${cardClass} ${className}`}>
      <div className="flex items-center gap-2.5">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-slate-900 text-white">
          <QrCode className="h-5 w-5" />
        </span>
        <div className="min-w-0 leading-tight">
          <p className="text-[11px] font-bold uppercase tracking-wide text-emerald-700">Mesa 4 · Pedido QR</p>
          <p className="truncate text-sm font-bold text-slate-900">Combo + 2 bebidas</p>
        </div>
      </div>
      <p className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-emerald-50 px-2 py-1 text-xs font-semibold text-emerald-700">
        <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" /> Directo a cocina
      </p>
    </div>
  );
}

function SalesCard({ className = '' }: { className?: string }) {
  return (
    <div className={`${cardClass} ${className}`}>
      <p className="text-[11px] font-semibold text-slate-500">Ventas de hoy</p>
      <p className="text-xl font-black tracking-tight text-slate-900">$1.284.000</p>
      <p className="mt-0.5 flex items-center gap-1 text-xs font-semibold text-emerald-600">
        <TrendingUp className="h-3.5 w-3.5" /> 56 pedidos hoy
      </p>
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
