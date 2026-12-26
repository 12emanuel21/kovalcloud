'use client';

import { ChevronLeft, ChevronRight } from 'lucide-react';
import { PAGE_SIZE } from './types';

interface Props {
  page: number;
  total: number;
  loading: boolean;
  onPage: (page: number) => void;
}

const btn =
  'inline-flex min-h-10 items-center gap-1 rounded-lg border border-zinc-700 px-3 text-xs font-semibold text-zinc-300 transition-colors hover:border-violet-500/50 hover:text-white disabled:cursor-not-allowed disabled:opacity-40';

/** Pie de tabla: "x–y de total" y Anterior / Siguiente */
export default function UsersPagination({ page, total, loading, onPage }: Props) {
  if (total === 0) return null;
  const from = (page - 1) * PAGE_SIZE + 1;
  const to = Math.min(page * PAGE_SIZE, total);
  const pages = Math.ceil(total / PAGE_SIZE);
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-zinc-800 px-3 py-3">
      <p className="text-xs text-zinc-400" aria-live="polite">{from}–{to} de {total}</p>
      <div className="flex items-center gap-2">
        <button type="button" className={btn} disabled={page <= 1 || loading} onClick={() => onPage(page - 1)}>
          <ChevronLeft className="h-4 w-4" /> Anterior
        </button>
        <span className="text-xs text-zinc-500">{page} / {pages}</span>
        <button type="button" className={btn} disabled={page >= pages || loading} onClick={() => onPage(page + 1)}>
          Siguiente <ChevronRight className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
