import type { Metadata } from 'next';
import {
  BarChart3,
  Bike,
  CalendarCheck,
  CheckCircle2,
  Compass,
  MessageCircle,
  QrCode,
  ShieldCheck,
  Target,
  type LucideIcon,
} from 'lucide-react';
import { SITE_URL, whatsappDigits } from '@/lib/landing';
import { LandingNavbar } from '@/components/landing/LandingNavbar';
import { HeroCtas } from '@/components/landing/HeroCtas';
import { HeroMockup } from '@/components/landing/HeroMockup';
import { DemoVideo } from '@/components/landing/DemoVideo';
import { PlanCards } from '@/components/landing/PlanCards';
import { LeadForm } from '@/components/landing/LeadForm';
import { LandingFooter } from '@/components/landing/LandingFooter';

// SEO: búsquedas reales ("KobePOS", "sistema de pedidos por WhatsApp para restaurantes", "menú QR para mesas",
// "software POS restaurantes Barranquilla"). Título ≤ 60 caracteres y descripción ≤ 160 para que Google no los corte.
const TITLE = 'KobePOS | Pedidos por WhatsApp y Menú QR para Restaurantes';
const DESCRIPTION =
  'KobePOS: sistema de pedidos por WhatsApp 24/7 y menú QR para mesas, con caja, cocina y repartidores. Software POS para restaurantes en Barranquilla y Colombia.';

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: TITLE,
  description: DESCRIPTION,
  keywords: [
    'KobePOS',
    'sistema de pedidos por WhatsApp para restaurantes',
    'menú QR para mesas',
    'carta digital QR restaurante',
    'software POS restaurantes',
    'software POS restaurantes Barranquilla',
    'POS para restaurantes Colombia',
    'pedidos a domicilio por WhatsApp',
    'comandas de cocina',
    'control de caja restaurante',
  ],
  applicationName: 'KobePOS',
  alternates: { canonical: SITE_URL },
  robots: { index: true, follow: true },
  openGraph: {
    type: 'website',
    url: SITE_URL,
    siteName: 'KobePOS',
    locale: 'es_CO',
    title: TITLE,
    description: DESCRIPTION,
  },
  twitter: { card: 'summary_large_image', title: TITLE, description: DESCRIPTION },
};

type Capability = { icon: LucideIcon; tag: string; title: string; text: string; channel?: boolean };

/** Las 6 capacidades que hoy funcionan en producción, sin tecnicismos */
const CAPABILITIES: Capability[] = [
  {
    icon: QrCode,
    tag: 'Canal 1 · Salón',
    channel: true,
    title: 'Atención en mesas con código QR',
    text: 'Imprime un stand por mesa, barra o terraza. El cliente escanea, ve tus promociones primero y pide sin esperar mesero. La comanda llega con el número exacto de mesa.',
  },
  {
    icon: MessageCircle,
    tag: 'Canal 2 · WhatsApp',
    channel: true,
    title: 'Pedidos por WhatsApp 24/7',
    text: 'Responde a varios clientes al mismo tiempo con tu carta siempre actualizada, promociones destacadas y sugerencias de adicionales que suben cada cuenta.',
  },
  {
    icon: ShieldCheck,
    tag: 'Control',
    title: 'Tu caja aprueba antes que la cocina',
    text: 'Validas el comprobante de pago, eliges el valor exacto del domicilio con botones rápidos y recién ahí entra la comanda a cocina, marcada como Mesa o Domicilio, con ticket y PDF.',
  },
  {
    icon: Bike,
    tag: 'Control',
    title: 'Despacho a repartidores y encuestas',
    text: 'Eliges qué domiciliario lleva el pedido: el cliente recibe por WhatsApp quién va en camino y el repartidor la dirección y el monto a cobrar. Al entregar, encuesta de 1 a 5 estrellas.',
  },
  {
    icon: CalendarCheck,
    tag: 'Control',
    title: 'Stock diario y reservas por mesa',
    text: 'Controlas las unidades del día para nunca vender agotados, cierras en un clic si hay una emergencia y recibes reservas por WhatsApp con porcentaje de adelanto.',
  },
  {
    icon: BarChart3,
    tag: 'Control',
    title: 'Ventas reales en vivo',
    text: 'Total vendido hoy, número de pedidos, ticket promedio y platos estrella, sin hacer cuentas a mano.',
  },
];

const PROOF = ['Sin contratos eternos', 'Te acompañamos en la configuración', 'Funciona con tu número de WhatsApp'];

/** Datos estructurados (Google): la empresa y el software */
function jsonLd() {
  const sales = whatsappDigits(process.env.NEXT_PUBLIC_SALES_WHATSAPP);
  const organization = {
    '@type': 'Organization',
    '@id': `${SITE_URL}/#organization`,
    name: 'KobePOS',
    url: SITE_URL,
    logo: `${SITE_URL}/logo-kobepos.png`,
    description: DESCRIPTION,
    areaServed: [
      { '@type': 'Country', name: 'Colombia' },
      { '@type': 'City', name: 'Barranquilla' },
    ],
    ...(sales
      ? { contactPoint: { '@type': 'ContactPoint', telephone: `+${sales}`, contactType: 'sales', availableLanguage: 'es' } }
      : {}),
  };
  const software = {
    '@type': 'SoftwareApplication',
    '@id': `${SITE_URL}/#software`,
    name: 'KobePOS',
    url: SITE_URL,
    applicationCategory: 'BusinessApplication',
    applicationSubCategory: 'Sistema POS para restaurantes',
    operatingSystem: 'Web',
    inLanguage: 'es-CO',
    description: DESCRIPTION,
    featureList: CAPABILITIES.map((capability) => capability.title),
    publisher: { '@id': `${SITE_URL}/#organization` },
    areaServed: { '@type': 'Country', name: 'Colombia' },
  };
  return { '@context': 'https://schema.org', '@graph': [organization, software] };
}

export default function LandingPage() {
  return (
    <div className="landing-root min-h-screen w-full bg-white text-slate-900">
      <script
        type="application/ld+json"
        // Contenido propio y estático; aun así se escapa "<" para que nunca cierre el <script>
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd()).replace(/</g, '\\u003c') }}
      />
      <LandingNavbar />

      <main>
        {/* Hero */}
        <section id="inicio" className="relative scroll-mt-20 overflow-hidden pt-28 sm:pt-32 lg:pt-36">
          <div aria-hidden className="absolute inset-x-0 top-0 h-[640px] bg-gradient-to-b from-emerald-50 via-white to-white" />
          <div className="relative mx-auto grid max-w-6xl items-center gap-14 px-5 pb-20 sm:px-8 lg:grid-cols-[1.1fr_1fr] lg:pb-28">
            <div>
              <p className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-emerald-200 bg-white px-3 py-1.5 text-[13px] font-semibold text-emerald-800 shadow-sm sm:gap-2 sm:px-3.5 sm:text-sm">
                <QrCode className="h-4 w-4 text-emerald-600" aria-hidden /> Mesas con código QR
                <span className="text-emerald-300" aria-hidden>
                  +
                </span>
                <MessageCircle className="h-4 w-4 text-emerald-600" aria-hidden /> WhatsApp 24/7
              </p>
              <h1 className="mt-6 text-4xl font-black leading-[1.08] tracking-tight text-slate-900 sm:text-5xl lg:text-[3.15rem]">
                Controla, gestiona y vende mejor todos los días, <span className="text-emerald-600">sin dejar escapar ni un solo pedido.</span>
              </h1>
              <p className="mt-6 max-w-xl text-lg leading-relaxed text-slate-600">
                Tus clientes piden desde la mesa escaneando un QR o por WhatsApp a cualquier hora. Tú apruebas el pago en caja, la cocina
                recibe la comanda exacta y el repartidor sale con todo claro.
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

        {/* Cómo funciona: demos en video */}
        <section id="como-funciona" className="scroll-mt-20 bg-slate-950 py-20 text-white sm:py-24">
          <div className="mx-auto max-w-6xl px-5 sm:px-8">
            <div className="mx-auto max-w-2xl text-center">
              <p className="text-sm font-bold uppercase tracking-widest text-emerald-400">Cómo funciona</p>
              <h2 className="mt-3 text-3xl font-black tracking-tight sm:text-4xl">Del QR o el WhatsApp a la cocina en segundos</h2>
              <p className="mt-4 text-lg leading-relaxed text-slate-300">
                Mira cómo KobePOS conecta tu salón, tu WhatsApp, la caja, la cocina y los repartidores en un solo lugar.
              </p>
            </div>
            <div className="mx-auto mt-10 max-w-5xl">
              <DemoVideo />
            </div>
          </div>
        </section>

        {/* Dos canales, un solo control */}
        <section id="funciones" aria-labelledby="funciones-title" className="scroll-mt-20 py-20 sm:py-24">
          <div className="mx-auto max-w-6xl px-5 sm:px-8">
            <div className="mx-auto max-w-2xl text-center">
              <p className="text-sm font-bold uppercase tracking-widest text-emerald-600">Dos canales, un solo control</p>
              <h2 id="funciones-title" className="mt-3 text-3xl font-black tracking-tight sm:text-4xl">
                Vende en el salón y por WhatsApp sin perder el orden
              </h2>
              <p className="mt-4 text-lg leading-relaxed text-slate-600">
                Los pedidos de tus mesas y de tu WhatsApp llegan a la misma caja, la misma cocina y los mismos números.
              </p>
            </div>
            <ul className="mt-12 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {CAPABILITIES.map(({ icon: Icon, tag, title, text, channel }) => (
                <li
                  key={title}
                  className={`group rounded-3xl border p-7 transition hover:-translate-y-1 hover:shadow-xl hover:shadow-emerald-900/5 ${
                    channel ? 'border-emerald-200 bg-emerald-50/50' : 'border-slate-200 bg-white shadow-sm hover:border-emerald-200'
                  }`}
                >
                  <div className="flex items-center justify-between gap-3">
                    <span
                      className={`flex h-12 w-12 items-center justify-center rounded-2xl transition ${
                        channel ? 'bg-emerald-600 text-white' : 'bg-emerald-50 text-emerald-600 group-hover:bg-emerald-600 group-hover:text-white'
                      }`}
                    >
                      <Icon className="h-6 w-6" aria-hidden />
                    </span>
                    <span
                      className={`rounded-full px-2.5 py-1 text-xs font-bold ${channel ? 'bg-emerald-600/10 text-emerald-800' : 'bg-slate-100 text-slate-600'}`}
                    >
                      {tag}
                    </span>
                  </div>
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
                Creamos KobePOS al lado de restaurantes reales: sabemos lo que es atender el salón, contestar el WhatsApp y despachar domicilios
                al mismo tiempo, todos los días.
              </p>
            </div>
            <div className="mt-12 grid gap-5 md:grid-cols-2">
              <article className="rounded-3xl border border-emerald-100 bg-white p-8 shadow-sm">
                <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-600 text-white">
                  <Target className="h-6 w-6" aria-hidden />
                </span>
                <h3 className="mt-5 text-xl font-black text-slate-900">Misión</h3>
                <p className="mt-3 text-base leading-relaxed text-slate-700">
                  Ayudar a restaurantes y negocios gastronómicos a vender más sin perder el orden, uniendo en un solo lugar los pedidos desde la
                  mesa con código QR, la atención rápida por WhatsApp y herramientas simples de caja, cocina y despacho a repartidores que
                  cualquier equipo puede usar desde el primer día.
                </p>
              </article>
              <article className="rounded-3xl border border-emerald-100 bg-white p-8 shadow-sm">
                <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-900 text-white">
                  <Compass className="h-6 w-6" aria-hidden />
                </span>
                <h3 className="mt-5 text-xl font-black text-slate-900">Visión</h3>
                <p className="mt-3 text-base leading-relaxed text-slate-700">
                  Convertirnos en el aliado operativo de referencia para los restaurantes de Latinoamérica, haciendo que la tecnología que antes
                  solo tenían las grandes cadenas —pedidos por QR y WhatsApp, control de caja y despacho a repartidores— sea accesible, rentable
                  y fácil de operar para cada cocina.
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
                Ambos planes incluyen menú QR por mesa, WhatsApp 24/7 y despacho a repartidores. Te armamos una propuesta a la medida de tu
                volumen de pedidos, sin letra pequeña.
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
                {[
                  'Te mostramos un pedido por QR y uno por WhatsApp de principio a fin',
                  'Resolvemos tus dudas sobre planes y configuración',
                  'Te decimos en cuánto tiempo puedes empezar',
                ].map((item) => (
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
