import Link from 'next/link';
import { Inbox } from 'lucide-react';

/** Acceso a la bandeja de interesados de la landing sin atender */
export default function LeadsBanner({ newLeadsCount }: { newLeadsCount: number | undefined }) {
  return (
    <Link
      href="/admin/leads"
      className={`inline-flex min-h-11 items-center gap-2 rounded-xl border px-3 text-sm font-semibold transition ${
        newLeadsCount ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25' : 'border-zinc-700 text-zinc-300 hover:bg-zinc-800'
      }`}
    >
      <Inbox className="h-4 w-4" aria-hidden />
      {newLeadsCount ? `${newLeadsCount} ${newLeadsCount === 1 ? 'interesado nuevo' : 'interesados nuevos'}` : 'Interesados'}
      {newLeadsCount ? <span className="text-emerald-300/80">· Ver bandeja</span> : null}
    </Link>
  );
}
