import { ChefHat, ShieldCheck, Smartphone } from 'lucide-react';
import { videoEmbed } from '@/lib/landing';
import { DemoPlayer } from './DemoPlayer';

const FLOW = [
  { icon: Smartphone, title: 'El cliente pide', text: 'Desde la mesa con el QR o por WhatsApp, a cualquier hora.' },
  { icon: ShieldCheck, title: 'Tu caja aprueba', text: 'Validas el pago y el domicilio antes de que entre a cocina.' },
  { icon: ChefHat, title: 'Cocina y despacho', text: 'Sale la comanda exacta y el repartidor recibe todo por WhatsApp.' },
];

/**
 * "Cómo funciona": reproductor con los 2 demos propios (pestañas). NEXT_PUBLIC_LANDING_VIDEO_URL
 * (YouTube, Vimeo o un .mp4) lo reemplaza por un único video si algún día se aloja afuera.
 */
export function DemoVideo() {
  const override = videoEmbed(process.env.NEXT_PUBLIC_LANDING_VIDEO_URL);

  return (
    <div>
      {override ? (
        <div className="rounded-[1.75rem] bg-gradient-to-br from-emerald-400/40 via-white/10 to-emerald-600/30 p-[1.5px] shadow-2xl shadow-emerald-950/40">
          <div className="relative aspect-video w-full overflow-hidden rounded-[1.7rem] bg-black">
            {override.kind === 'file' ? (
              <video className="absolute inset-0 h-full w-full" src={override.src} controls playsInline preload="metadata">
                Tu navegador no puede reproducir este video.
              </video>
            ) : (
              <iframe
                className="absolute inset-0 h-full w-full"
                src={override.src}
                title="Video de presentación de KobePOS"
                loading="lazy"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                referrerPolicy="strict-origin-when-cross-origin"
                allowFullScreen
              />
            )}
          </div>
        </div>
      ) : (
        <DemoPlayer />
      )}

      <ol className="mt-8 grid gap-3 sm:grid-cols-3">
        {FLOW.map(({ icon: Icon, title, text }, index) => (
          <li key={title} className="flex items-start gap-3 rounded-2xl border border-white/10 bg-white/[0.04] p-4">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-300">
              <Icon className="h-5 w-5" aria-hidden />
            </span>
            <div>
              <p className="text-sm font-bold text-white">
                <span className="text-emerald-400">{index + 1}.</span> {title}
              </p>
              <p className="mt-0.5 text-sm leading-relaxed text-slate-400">{text}</p>
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}
