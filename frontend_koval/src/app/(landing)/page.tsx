import type { Metadata } from 'next';
import {
  BarChart3,
  Bike,
  CheckCircle2,
  Compass,
  MessageCircle,
  Printer,
  ShieldCheck,
  Target,
  Zap,
} from 'lucide-react';
import { SITE_URL } from '@/lib/landing';
import { LandingNavbar } from '@/components/landing/LandingNavbar';
import { HeroCtas } from '@/components/landing/HeroCtas';
import { HeroMockup } from '@/components/landing/HeroMockup';
import { DemoVideo } from '@/components/landing/DemoVideo';
import { PlanCards } from '@/components/landing/PlanCards';
import { LeadForm } from '@/components/landing/LeadForm';
import { LandingFooter } from '@/components/landing/LandingFooter';

const TITLE = 'KobePOS | Pedidos por WhatsApp y Control Total para Restaurantes';
const DESCRIPTION =
  'Recibe pedidos por WhatsApp con un asistente que atiende al instante, aprueba pagos y domicilios en segundos e imprime la comanda en cocina. Pide tu demostración gratis.';

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: '/' },
  openGraph: {
    type: 'website',
    url: '/',
    siteName: 'KobePOS',
    locale: 'es_CO',
    title: TITLE,
    description: DESCRIPTION,
  },
  twitter: { card: 'summary_large_image', title: TITLE, description: DESCRIPTION },
};

const BENEFITS = [
  {
    icon: MessageCircle,
    title: 'Atención 24/7 por WhatsApp',
    text: 'Tu asistente responde al instante, muestra la carta y toma el pedido completo, aunque estés en plena hora pico.',
  },
  {
    icon: ShieldCheck,
    title: 'Pagos bajo tu control',
    text: 'Ningún pedido pasa a cocina sin que tu caja apruebe el comprobante. Cero transferencias “fantasma”.',
  },
  {
    icon: Bike,
    title: 'Domicilios con valor exacto',
    text: 'Tu cajera elige el valor del domicilio con un toque y el cliente recibe el total correcto al momento.',
  },
  {
    icon: Printer,
    title: 'Comandas sin errores',
    text: 'Imprime la comanda o el ticket y descarga el comprobante PDF. La cocina recibe el pedido tal como lo pidió el cliente.',
  },
  {
    icon: Zap,
    title: 'Promociones que venden',
    text: 'Activa promociones gancho y el asistente las ofrece en el momento justo para subir el valor de cada pedido.',
  },
  {
    icon: BarChart3,
    title: 'Tus números claros',
    text: 'Ventas del día, platos más pedidos y horas fuertes en un tablero sencillo, desde el celular o el computador.',
  },
];

const PROOF = ['Sin contratos eternos', 'Te acompañamos en la configuración', 'Funciona con tu número de WhatsApp'];

export default function LandingPage() {
  return (
    <div className="landing-root min-h-screen w-full bg-white text-slate-900">
      <LandingNavbar />

      <main>
        {/* Hero */}
        <section id="inicio" className="relative scroll-mt-20 overflow-hidden pt-28 sm:pt-32 lg:pt-36">
          <div aria-hidden className="absolute inset-x-0 top-0 -z-0 h-[640px] bg-gradient-to-b from-emerald-50 via-white to-white" />
          <div className="relative mx-auto grid max-w-6xl items-center gap-14 px-5 pb-20 sm:px-8 lg:grid-cols-[1.1fr_1fr] lg:pb-28">
            <div>
              <p className="inline-flex items-center gap-2 rounded-full border border-emerald-200 bg-white px-3.5 py-1.5 text-sm font-semibold text-emerald-700 shadow-sm">
                <span className="h-2 w-2 rounded-full bg-emerald-500" aria-hidden /> Para restaurantes que venden por WhatsApp
              </p>
              <h1 className="mt-6 text-4xl font-black leading-[1.08] tracking-tight text-slate-900 sm:text-5xl lg:text-[3.4rem]">
                Deja de perder pedidos en WhatsApp y toma el <span className="text-emerald-600">control total</span> de tu restaurante.
              </h1>
              <p className="mt-6 max-w-xl text-lg leading-relaxed text-slate-600">
                KobePOS atiende a tus clientes al instante, organiza cada pedido para tu caja y lo envía a cocina listo para preparar.
                Más ventas, menos caos.
              </p>
              <HeroCtas />
              <ul className="mt-8 flex flex-col gap-2 text-sm font-medium text-slate-600 sm:flex-row sm:flex-wrap sm:gap-x-6">
                {PROOF.map((item) => (
                  <li key={item} className="flex items-center gap-2">
                    <CheckCircle2 className="h-4 w-4 text-emerald-600" aria-hidden /> {item}
                  </li>
                ))}
              </ul>
            </div>
            <HeroMockup />
          </div>
        </section>

        {/* Cómo funciona */}
        <section id="como-funciona" className="scroll-mt-20 bg-slate-950 py-20 text-white sm:py-24">
          <div className="mx-auto max-w-6xl px-5 sm:px-8">
            <div className="mx-auto max-w-2xl text-center">
              <p className="text-sm font-bold uppercase tracking-widest text-emerald-400">Cómo funciona</p>
              <h2 className="mt-3 text-3xl font-black tracking-tight sm:text-4xl">De un mensaje de WhatsApp a la cocina en segundos</h2>
              <p className="mt-4 text-lg leading-relaxed text-slate-300">
                Mira cómo un pedido recorre tu restaurante sin papelitos, sin capturas perdidas y sin llamadas de confirmación.
              </p>
            </div>
            <div className="mx-auto mt-12 max-w-5xl">
              <DemoVideo />
            </div>
          </div>
        </section>

        {/* Beneficios */}
        <section aria-labelledby="beneficios-title" className="py-20 sm:py-24">
          <div className="mx-auto max-w-6xl px-5 sm:px-8">
            <div className="mx-auto max-w-2xl text-center">
              <p className="text-sm font-bold uppercase tracking-widest text-emerald-600">Beneficios</p>
              <h2 id="beneficios-title" className="mt-3 text-3xl font-black tracking-tight sm:text-4xl">
                Todo lo que tu restaurante necesita para vender más
              </h2>
            </div>
            <ul className="mt-12 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {BENEFITS.map(({ icon: Icon, title, text }) => (
                <li key={title} className="group rounded-3xl border border-slate-200 bg-white p-7 shadow-sm transition hover:-translate-y-1 hover:border-emerald-200 hover:shadow-xl hover:shadow-emerald-900/5">
                  <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600 transition group-hover:bg-emerald-600 group-hover:text-white">
                    <Icon className="h-6 w-6" aria-hidden />
                  </span>
                  <h3 className="mt-5 text-lg font-bold text-slate-900">{title}</h3>
                  <p className="mt-2 text-[15px] leading-relaxed text-slate-600">{text}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* Quiénes somos */}
        <section id="nosotros" className="scroll-mt-20 bg-emerald-50/60 py-20 sm:py-24">
          <div className="mx-auto max-w-6xl px-5 sm:px-8">
            <div className="mx-auto max-w-2xl text-center">
              <p className="text-sm font-bold uppercase tracking-widest text-emerald-700">Quiénes somos</p>
              <h2 className="mt-3 text-3xl font-black tracking-tight sm:text-4xl">Un equipo que entiende la cocina por dentro</h2>
              <p className="mt-4 text-lg leading-relaxed text-slate-600">
                Creamos KobePOS al lado de restaurantes reales: sabemos lo que es un viernes con el WhatsApp lleno y la cocina a tope.
              </p>
            </div>
            <div className="mt-12 grid gap-5 md:grid-cols-2">
              <article className="rounded-3xl border border-emerald-100 bg-white p-8 shadow-sm">
                <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-600 text-white">
                  <Target className="h-6 w-6" aria-hidden />
                </span>
                <h3 className="mt-5 text-xl font-black text-slate-900">Misión</h3>
                <p className="mt-3 text-base leading-relaxed text-slate-700">
                  Ayudar a restaurantes y negocios gastronómicos a vender más sin perder el orden, combinando atención rápida por WhatsApp con herramientas simples de caja y cocina que cualquier equipo puede usar desde el primer día.
                </p>
              </article>
              <article className="rounded-3xl border border-emerald-100 bg-white p-8 shadow-sm">
                <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-900 text-white">
                  <Compass className="h-6 w-6" aria-hidden />
                </span>
                <h3 className="mt-5 text-xl font-black text-slate-900">Visión</h3>
                <p className="mt-3 text-base leading-relaxed text-slate-700">
                  Convertirnos en el aliado operativo de referencia para los restaurantes de Latinoamérica, haciendo que la tecnología que antes solo tenían las grandes cadenas sea accesible, rentable y fácil de operar para cada cocina.
                </p>
              </article>
            </div>
          </div>
        </section>

        {/* Planes */}
        <section id="planes" className="scroll-mt-20 py-20 sm:py-24">
          <div className="mx-auto max-w-6xl px-5 sm:px-8">
            <div className="mx-auto max-w-2xl text-center">
              <p className="text-sm font-bold uppercase tracking-widest text-emerald-600">Planes</p>
              <h2 className="mt-3 text-3xl font-black tracking-tight sm:text-4xl">Elige cómo quieres crecer</h2>
              <p className="mt-4 text-lg leading-relaxed text-slate-600">
                Te armamos una propuesta a la medida de tu volumen de pedidos. Sin letra pequeña.
              </p>
            </div>
            <div className="mt-14">
              <PlanCards />
            </div>
          </div>
        </section>

        {/* Formulario de demo */}
        <section id="demo" className="scroll-mt-20 bg-gradient-to-b from-slate-50 to-emerald-50/70 py-20 sm:py-24">
          <div className="mx-auto grid max-w-6xl gap-12 px-5 sm:px-8 lg:grid-cols-[0.9fr_1.1fr] lg:items-start">
            <div className="lg:sticky lg:top-28">
              <p className="text-sm font-bold uppercase tracking-widest text-emerald-600">Demostración gratis</p>
              <h2 className="mt-3 text-3xl font-black tracking-tight sm:text-4xl">Mira KobePOS funcionando con la carta de tu restaurante</h2>
              <p className="mt-4 text-lg leading-relaxed text-slate-600">
                Déjanos tus datos y un asesor te escribe por WhatsApp para agendar una demostración corta, sin compromiso.
              </p>
              <ul className="mt-6 space-y-3 text-base text-slate-700">
                {['Te mostramos un pedido real de principio a fin', 'Resolvemos tus dudas sobre planes y configuración', 'Te decimos en cuánto tiempo puedes empezar'].map((item) => (
                  <li key={item} className="flex items-start gap-3">
                    <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" aria-hidden /> {item}
                  </li>
                ))}
              </ul>
            </div>
            <LeadForm />
          </div>
        </section>
      </main>

      <LandingFooter />
    </div>
  );
}
