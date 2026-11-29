'use client';

import React, { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { Heart, Loader2, Star } from 'lucide-react';

const API_URL = '/api';
const LABELS = ['', 'Muy mala', 'Mala', 'Regular', 'Buena', '¡Excelente!'];

interface FeedbackInfo {
  restaurant: { name: string; slug: string; logoUrl: string | null };
  dailyNumber: number;
  customerFirstName: string | null;
  completed: boolean;
  rating: number | null;
}

const ref = (n: number) => `#${String(n).padStart(2, '0')}`;

/** /feedback/<token>: encuesta del cliente (enlace único que le llega por WhatsApp) */
export default function FeedbackPage() {
  const { token } = useParams<{ token: string }>();
  const [info, setInfo] = useState<FeedbackInfo | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetch(`${API_URL}/public/feedback/${encodeURIComponent(token)}`, { cache: 'no-store' })
      .then(async (res) => {
        if (!res.ok) throw new Error(res.status === 404 ? 'Esta encuesta no existe o ya no está disponible.' : 'No pudimos cargar la encuesta. Intenta de nuevo.');
        return res.json() as Promise<FeedbackInfo>;
      })
      .then((data) => {
        if (cancelled) return;
        setInfo(data);
        setDone(data.completed);
      })
      .catch((err: unknown) => {
        if (!cancelled) setLoadError(err instanceof Error ? err.message : 'No pudimos cargar la encuesta.');
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!rating) return;
    setSending(true);
    setError(null);
    try {
      const res = await fetch(`${API_URL}/public/feedback/${encodeURIComponent(token)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rating, ...(comment.trim() ? { comment: comment.trim() } : {}) }),
      });
      // Ya respondida (otra pestaña o doble envío): igual se muestra el agradecimiento
      if (!res.ok && res.status !== 409) {
        const data = await res.json().catch(() => ({}));
        throw new Error((Array.isArray(data.message) ? data.message.join('. ') : data.message) || 'No pudimos enviar tu respuesta.');
      }
      setDone(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No pudimos enviar tu respuesta.');
    } finally {
      setSending(false);
    }
  };

  return (
    <main className="flex min-h-screen flex-col items-center bg-gradient-to-b from-amber-50 to-white px-4 py-8 text-slate-900">
      <div className="w-full max-w-md flex-1">
        {loadError ? (
          <p className="mt-16 rounded-2xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-600">{loadError}</p>
        ) : !info ? (
          <div className="mt-24 flex justify-center text-slate-400" aria-label="Cargando">
            <Loader2 className="h-8 w-8 animate-spin" />
          </div>
        ) : (
          <div className="space-y-6">
            <header className="flex flex-col items-center gap-3 text-center">
              {info.restaurant.logoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element -- logo del local
                <img src={info.restaurant.logoUrl} alt={info.restaurant.name} className="h-20 w-20 rounded-2xl object-cover shadow-md" />
              ) : (
                <span className="flex h-20 w-20 items-center justify-center rounded-2xl bg-amber-500 text-3xl font-black text-white shadow-md">
                  {info.restaurant.name.charAt(0)}
                </span>
              )}
              <p className="text-sm font-semibold text-slate-500">{info.restaurant.name}</p>
            </header>

            {done ? (
              <section className="space-y-3 rounded-3xl bg-white p-6 text-center shadow-sm ring-1 ring-slate-200" aria-live="polite">
                <Heart className="mx-auto h-12 w-12 fill-rose-500 text-rose-500" />
                <h1 className="text-2xl font-black">¡Gracias{info.customerFirstName ? `, ${info.customerFirstName}` : ''}!</h1>
                <p className="text-slate-600">Tu opinión nos ayuda a mejorar cada pedido. ¡Te esperamos pronto!</p>
              </section>
            ) : (
              <form onSubmit={submit} className="space-y-6 rounded-3xl bg-white p-6 shadow-sm ring-1 ring-slate-200">
                <div className="text-center">
                  <h1 className="text-2xl font-black leading-tight">¿Cómo estuvo tu pedido {ref(info.dailyNumber)}?</h1>
                  <p className="mt-1 text-sm text-slate-500">Toca las estrellas para calificar</p>
                </div>
                <div role="radiogroup" aria-label="Calificación de 1 a 5 estrellas" className="flex justify-center gap-1">
                  {[1, 2, 3, 4, 5].map((value) => (
                    <button
                      key={value}
                      type="button"
                      role="radio"
                      aria-checked={rating === value}
                      aria-label={`${value} ${value === 1 ? 'estrella' : 'estrellas'}`}
                      onClick={() => setRating(value)}
                      className="flex h-14 w-14 items-center justify-center rounded-2xl transition active:scale-90"
                    >
                      <Star className={`h-11 w-11 transition ${value <= rating ? 'fill-amber-400 text-amber-400' : 'text-slate-300'}`} />
                    </button>
                  ))}
                </div>
                <p className="h-5 text-center text-sm font-semibold text-amber-600" aria-live="polite">
                  {LABELS[rating]}
                </p>
                <label className="block">
                  <span className="mb-1.5 block text-sm font-semibold text-slate-700">¿Algo que quieras contarnos? (opcional)</span>
                  <textarea
                    value={comment}
                    onChange={(e) => setComment(e.target.value)}
                    maxLength={500}
                    rows={3}
                    placeholder="Lo que más te gustó o lo que podemos mejorar"
                    className="w-full rounded-2xl border border-slate-300 px-4 py-3 text-base outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20"
                  />
                </label>
                {error && (
                  <p role="alert" className="rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-700">
                    {error}
                  </p>
                )}
                <button
                  type="submit"
                  disabled={!rating || sending}
                  className="flex min-h-14 w-full items-center justify-center gap-2 rounded-2xl bg-slate-900 text-base font-bold text-white transition hover:bg-slate-800 disabled:opacity-40"
                >
                  {sending && <Loader2 className="h-5 w-5 animate-spin" />}
                  Enviar calificación
                </button>
              </form>
            )}
          </div>
        )}
      </div>
      <p className="pt-8 text-xs text-slate-400">Encuestas de satisfacción por KobePOS</p>
    </main>
  );
}
