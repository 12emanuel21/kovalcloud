import { ArrowDown, ArrowRight, ChefHat, MessageCircle, ShieldCheck } from 'lucide-react';
import { videoEmbed } from '@/lib/landing';

const STEPS = [
  {
    icon: MessageCircle,
    title: 'Cliente escribe por WhatsApp',
    text: 'El asistente responde al instante, muestra tu carta y arma el pedido completo.',
  },
  {
    icon: ShieldCheck,
    title: 'Tú apruebas pago y domicilio',
    text: 'Tu cajera revisa el comprobante y toca el valor exacto del domicilio.',
  },
  {
    icon: ChefHat,
    title: 'Cocina imprime y despacha',
    text: 'La comanda sale al instante y el cliente recibe el aviso de su pedido.',
  },
];

/**
 * Video de "Cómo funciona" (16:9). Con NEXT_PUBLIC_LANDING_VIDEO_URL (YouTube, Vimeo o /videos/demo.mp4)
 * muestra el reproductor; sin ella, una vista previa del flujo en 3 pasos.
 */
export function DemoVideo() {
  const video = videoEmbed(process.env.NEXT_PUBLIC_LANDING_VIDEO_URL);

  return (
    <div className="relative rounded-[1.75rem] bg-gradient-to-br from-emerald-400/40 via-white/10 to-emerald-600/30 p-[1.5px] shadow-2xl shadow-emerald-950/40">
      <div className="overflow-hidden rounded-[1.7rem] bg-slate-950">
        {/* Barra superior tipo ventana */}
        <div className="flex items-center gap-1.5 border-b border-white/10 px-4 py-3">
          <span className="h-2.5 w-2.5 rounded-full bg-rose-400/80" />
          <span className="h-2.5 w-2.5 rounded-full bg-amber-300/80" />
          <span className="h-2.5 w-2.5 rounded-full bg-emerald-400/80" />
          <span className="ml-3 truncate text-xs font-medium text-slate-400">KobePOS · así se ve un pedido de principio a fin</span>
        </div>

        {video ? (
          <div className="relative aspect-video w-full bg-black">
            {video.kind === 'file' ? (
              <video className="absolute inset-0 h-full w-full" src={video.src} controls playsInline preload="metadata">
                Tu navegador no puede reproducir este video.
              </video>
            ) : (
              <iframe
                className="absolute inset-0 h-full w-full"
                src={video.src}
                title="Video de presentación de KobePOS"
                loading="lazy"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                referrerPolicy="strict-origin-when-cross-origin"
                allowFullScreen
              />
            )}
          </div>
        ) : (
          <div className="relative w-full md:aspect-video">
            <div
              aria-hidden
              className="absolute inset-0 opacity-40 [background-image:radial-gradient(circle_at_1px_1px,rgba(16,185,129,0.35)_1px,transparent_0)] [background-size:22px_22px]"
            />
            <div aria-hidden className="absolute -top-24 left-1/2 h-64 w-64 -translate-x-1/2 rounded-full bg-emerald-500/25 blur-3xl" />
            <ol className="relative grid h-full items-center gap-3 p-5 sm:p-8 md:grid-cols-[1fr_auto_1fr_auto_1fr] md:gap-4 md:p-10">
              {STEPS.map(({ icon: Icon, title, text }, index) => (
                <li key={title} className="contents">
                  <div className="rounded-2xl border border-white/10 bg-white/[0.06] p-5 backdrop-blur-sm md:p-6">
                    <div className="flex items-center gap-3">
                      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-500 text-white shadow-lg shadow-emerald-500/30">
                        <Icon className="h-5 w-5" aria-hidden />
                      </span>
                      <span className="text-xs font-bold uppercase tracking-widest text-emerald-300">Paso {index + 1}</span>
                    </div>
                    <h3 className="mt-4 text-lg font-bold leading-snug text-white">{title}</h3>
                    <p className="mt-1.5 text-sm leading-relaxed text-slate-300">{text}</p>
                  </div>
                  {index < STEPS.length - 1 && (
                    <div aria-hidden className="flex justify-center text-emerald-400">
                      <ArrowDown className="h-5 w-5 md:hidden" />
                      <ArrowRight className="hidden h-6 w-6 md:block" />
                    </div>
                  )}
                </li>
              ))}
            </ol>
          </div>
        )}
      </div>
    </div>
  );
}
