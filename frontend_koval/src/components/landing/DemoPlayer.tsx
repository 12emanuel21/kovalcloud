'use client';

import { useRef, useState } from 'react';
import { ArrowRight, Play, RotateCcw } from 'lucide-react';
import { requestDemo } from './scroll';

/** Videos propios (frontend_koval/public/videos). Los .mp4 no van en git: se copian en el servidor */
export const DEMO_VIDEOS = [
  {
    id: 'rapida',
    tab: 'Resumen rápido',
    duration: '53 seg',
    src: '/videos/demo-rapida.mp4',
    poster: '/videos/demo-rapida-poster.jpg',
    // El primero se ve de entrada: basta con metadatos (duración) sin descargar el video
    preload: 'metadata',
  },
  {
    id: 'completa',
    tab: 'Recorrido completo',
    duration: '1:46 min',
    src: '/videos/demo-completa.mp4',
    poster: '/videos/demo-completa-poster.jpg',
    preload: 'none',
  },
] as const;

type Phase = 'idle' | 'playing' | 'ended';

/** Reproductor 16:9 con pestañas: póster + botón de play, controles nativos al reproducir */
export function DemoPlayer() {
  const [active, setActive] = useState(0);
  const [phase, setPhase] = useState<Phase>('idle');
  const videoRef = useRef<HTMLVideoElement>(null);
  const tabsRef = useRef<Array<HTMLButtonElement | null>>([]);
  const video = DEMO_VIDEOS[active];

  const select = (index: number) => {
    if (index === active) return;
    videoRef.current?.pause();
    setActive(index);
    setPhase('idle');
  };

  const play = () => {
    const el = videoRef.current;
    if (!el) return;
    if (phase === 'ended') el.currentTime = 0;
    setPhase('playing');
    // Si el navegador bloquea la reproducción, quedan los controles nativos para intentarlo
    void el.play().catch(() => undefined);
  };

  // Flechas izquierda/derecha entre pestañas (patrón ARIA de tabs)
  const onTabKey = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
    event.preventDefault();
    const next = (active + (event.key === 'ArrowRight' ? 1 : -1) + DEMO_VIDEOS.length) % DEMO_VIDEOS.length;
    select(next);
    tabsRef.current[next]?.focus();
  };

  return (
    <div>
      <div role="tablist" aria-label="Videos de demostración" className="mx-auto mb-5 flex w-fit max-w-full gap-1 rounded-2xl border border-white/10 bg-white/5 p-1">
        {DEMO_VIDEOS.map((item, index) => {
          const selected = index === active;
          return (
            <button
              key={item.id}
              ref={(el) => {
                tabsRef.current[index] = el;
              }}
              type="button"
              role="tab"
              id={`demo-tab-${item.id}`}
              aria-selected={selected}
              aria-controls="demo-video-panel"
              tabIndex={selected ? 0 : -1}
              onClick={() => select(index)}
              onKeyDown={onTabKey}
              className={`min-h-11 rounded-xl px-3 text-sm font-semibold transition sm:px-5 sm:text-[15px] ${
                selected ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-300 hover:bg-white/10 hover:text-white'
              }`}
            >
              {item.tab} <span className={selected ? 'text-emerald-600' : 'text-slate-400'}>({item.duration})</span>
            </button>
          );
        })}
      </div>

      <div className="rounded-[1.75rem] bg-gradient-to-br from-emerald-400/40 via-white/10 to-emerald-600/30 p-[1.5px] shadow-2xl shadow-emerald-950/40">
        <div
          id="demo-video-panel"
          role="tabpanel"
          aria-labelledby={`demo-tab-${video.id}`}
          className="relative aspect-video w-full overflow-hidden rounded-[1.7rem] bg-slate-950"
        >
          <video
            // key: al cambiar de pestaña se monta un <video> nuevo (corta la descarga del anterior)
            key={video.id}
            ref={videoRef}
            className="absolute inset-0 h-full w-full"
            poster={video.poster}
            preload={video.preload}
            playsInline
            controls={phase === 'playing'}
            controlsList="nodownload"
            onPlay={() => setPhase('playing')}
            onEnded={() => setPhase('ended')}
          >
            <source src={video.src} type="video/mp4" />
            Tu navegador no puede reproducir este video.
          </video>

          {phase === 'idle' && (
            <button
              type="button"
              onClick={play}
              aria-label={`Reproducir ${video.tab.toLowerCase()} (${video.duration})`}
              className="group absolute inset-0 flex flex-col items-center justify-center gap-3 bg-gradient-to-t from-slate-950/70 via-slate-950/10 to-slate-950/20 text-white transition hover:from-slate-950/60"
            >
              <span className="relative flex h-16 w-16 items-center justify-center sm:h-24 sm:w-24">
                <span className="absolute inset-0 rounded-full bg-emerald-500/40 motion-safe:animate-ping motion-safe:[animation-duration:2s]" />
                <span className="relative flex h-full w-full items-center justify-center rounded-full bg-emerald-500 shadow-2xl shadow-emerald-500/40 transition group-hover:scale-105 group-hover:bg-emerald-400">
                  <Play className="ml-1 h-7 w-7 fill-current sm:h-10 sm:w-10" aria-hidden />
                </span>
              </span>
              <span className="rounded-full bg-slate-950/70 px-3 py-1 text-xs font-semibold backdrop-blur-sm sm:text-sm">
                {video.tab} · {video.duration}
              </span>
            </button>
          )}

          {phase === 'ended' && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-slate-950/85 p-4 text-center text-white backdrop-blur-sm sm:gap-4">
              <p className="text-lg font-black tracking-tight sm:text-2xl">¿Te imaginas esto en tu restaurante?</p>
              <div className="flex flex-col gap-2 sm:flex-row sm:gap-3">
                <button
                  type="button"
                  onClick={() => requestDemo()}
                  className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-emerald-500 px-5 text-sm font-bold text-white shadow-lg shadow-emerald-500/30 transition hover:bg-emerald-400 sm:text-base"
                >
                  Solicitar demostración gratis <ArrowRight className="h-4 w-4" aria-hidden />
                </button>
                <button
                  type="button"
                  onClick={play}
                  className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-white/25 px-5 text-sm font-semibold text-white transition hover:bg-white/10 sm:text-base"
                >
                  <RotateCcw className="h-4 w-4" aria-hidden /> Ver de nuevo
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
