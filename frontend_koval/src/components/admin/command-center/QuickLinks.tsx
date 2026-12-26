import { BrainCircuit, Cloud, ExternalLink, MessageCircle, Server, TrendingUp, type LucideIcon } from 'lucide-react';

/** Consolas externas (1 clic). Se configuran con NEXT_PUBLIC_LINK_* al construir el frontend */
const QUICK_LINKS: Array<{ label: string; href: string; icon: LucideIcon }> = [
  { label: 'Google AI Studio', href: process.env.NEXT_PUBLIC_LINK_AI_STUDIO || 'https://aistudio.google.com/app/apikey', icon: BrainCircuit },
  { label: 'Facturación Gemini', href: process.env.NEXT_PUBLIC_LINK_GEMINI_BILLING || 'https://console.cloud.google.com/billing', icon: TrendingUp },
  { label: 'Meta WhatsApp Manager', href: process.env.NEXT_PUBLIC_LINK_META_BUSINESS || 'https://business.facebook.com/wa/manage/home/', icon: MessageCircle },
  { label: 'Cloudflare', href: process.env.NEXT_PUBLIC_LINK_CLOUDFLARE || 'https://dash.cloudflare.com/', icon: Cloud },
  { label: 'Hetzner Cloud', href: process.env.NEXT_PUBLIC_LINK_HETZNER || 'https://console.hetzner.cloud/', icon: Server },
];

export default function QuickLinks() {
  return (
    <nav aria-label="Accesos rápidos" className="flex flex-wrap gap-2">
      {QUICK_LINKS.map(({ label, href, icon: Icon }) => (
        <a
          key={label}
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-zinc-700 bg-zinc-900 px-3 text-xs font-semibold text-zinc-200 transition hover:border-violet-500/50 hover:text-white"
        >
          <Icon className="h-4 w-4 text-violet-300" aria-hidden />
          {label}
          <ExternalLink className="h-3 w-3 text-zinc-500" aria-hidden />
        </a>
      ))}
    </nav>
  );
}
