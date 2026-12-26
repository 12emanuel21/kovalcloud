import React from 'react';
import Link from 'next/link';
import { BrainCircuit, Database, LifeBuoy, MessageCircle, type LucideIcon } from 'lucide-react';
import { ago } from '@/lib/admin/format';
import type { CommandCenter } from '../types';
import { TONE, WHATSAPP_BADGE, type Tone } from './badges';

function RadarCard({ title, icon: Icon, tone, value, children }: { title: string; icon: LucideIcon; tone: Tone; value: string; children?: React.ReactNode }) {
  return (
    <section aria-label={title} className={`rounded-2xl border p-4 ${TONE[tone]}`}>
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-bold uppercase tracking-wide text-zinc-300">{title}</p>
        <Icon className="h-4 w-4 text-zinc-300" aria-hidden />
      </div>
      <p className="mt-2 text-lg font-black text-white">{value}</p>
      <div className="mt-1 space-y-1 text-xs text-zinc-300">{children}</div>
    </section>
  );
}

/** Radar de Catástrofes: Gemini, sesiones de WhatsApp, infraestructura y soporte (solo lectura) */
export default function RadarPanel({ radar }: { radar: CommandCenter['radar'] | undefined }) {
  if (!radar) {
    return (
      <div aria-label="Radar de Catástrofes" role="region" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="h-32 animate-pulse rounded-2xl border border-zinc-800 bg-zinc-900" />
        ))}
      </div>
    );
  }
  const { gemini, whatsapp, infrastructure: infra, supportTickets } = radar;
  const infraOk = Boolean(infra.database.ok && (infra.redis.ok || !infra.redis.configured) && infra.baileysService.ok);
  const whatsappTone: Tone = whatsapp.failing.some((f) => f.state === 'DISCONNECTED' || f.state === 'ERROR') ? 'bad' : whatsapp.failing.length ? 'warn' : 'ok';

  return (
    <div aria-label="Radar de Catástrofes" role="region" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <RadarCard
        title="Salud Gemini IA"
        icon={BrainCircuit}
        tone={gemini.status === 'ALERT' ? 'bad' : gemini.status === 'RECENT' ? 'warn' : 'ok'}
        value={gemini.status === 'ALERT' ? 'Alerta de cuota o saldo' : gemini.status === 'RECENT' ? 'Recuperada' : 'Saludable'}
      >
        {gemini.lastError ? (
          <>
            <p className="font-mono">{gemini.lastError.code}</p>
            <p className="line-clamp-2 text-zinc-400" title={gemini.lastError.message}>
              {gemini.lastError.message}
            </p>
            <p>Último error {ago(gemini.lastError.minutesAgo)}</p>
          </>
        ) : (
          <p>Sin errores de cuota, saldo ni clave</p>
        )}
      </RadarCard>
      <RadarCard title="Sesiones WhatsApp" icon={MessageCircle} tone={whatsappTone} value={`${whatsapp.connected}/${whatsapp.total} conectadas`}>
        {whatsapp.failing.length === 0 ? (
          <p>Todas las líneas responden</p>
        ) : (
          <ul className="space-y-0.5">
            {whatsapp.failing.slice(0, 4).map((f) => (
              <li key={f.restaurantId} className="truncate">
                <span className={WHATSAPP_BADGE[f.state].className}>{WHATSAPP_BADGE[f.state].label}</span> {f.name}
                <span className="text-zinc-400">
                  {' '}
                  · {f.channel === 'META' ? 'Meta' : 'Baileys'}
                  {f.minutesDown !== null ? ` · ${ago(f.minutesDown)}` : ''}
                </span>
              </li>
            ))}
            {whatsapp.failing.length > 4 && <li>…y {whatsapp.failing.length - 4} más</li>}
          </ul>
        )}
      </RadarCard>
      <RadarCard title="Infraestructura" icon={Database} tone={infraOk ? 'ok' : 'bad'} value={infraOk ? 'Operativa' : 'Con fallas'}>
        <p>
          {infra.database.ok ? '🟢' : '🔴'} Base de datos{infra.database.latencyMs !== null ? ` · ${infra.database.latencyMs} ms` : ''}
        </p>
        <p>
          {!infra.redis.configured ? '⚪' : infra.redis.ok ? '🟢' : '🔴'} Redis
          {infra.redis.latencyMs !== null ? ` · ${infra.redis.latencyMs} ms` : !infra.redis.configured ? ' · no configurado' : ''}
        </p>
        <p>
          {infra.baileysService.ok ? '🟢' : '🔴'} Servicio WhatsApp (Baileys){infra.baileysService.ok ? ` · ${infra.baileysService.sessions} sesiones` : ''}
        </p>
      </RadarCard>
      <RadarCard
        title="Soporte"
        icon={LifeBuoy}
        tone={supportTickets.open > 0 ? 'warn' : 'ok'}
        value={`${supportTickets.open} ${supportTickets.open === 1 ? 'ticket abierto' : 'tickets abiertos'}`}
      >
        <Link href="/admin/tickets" className="inline-flex min-h-10 items-center font-semibold text-violet-300 hover:underline">
          Ver Soporte Global →
        </Link>
      </RadarCard>
    </div>
  );
}
