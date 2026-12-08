'use client';

import { useEffect, useState } from 'react';
import { CheckCircle2, Loader2, MessageCircle, Send } from 'lucide-react';
import { DAILY_ORDER_OPTIONS, leadSourceFromSearch, whatsappLink, type PlanInterest } from '@/lib/landing';
import { PLAN_INTEREST_EVENT } from './scroll';

const SALES_WHATSAPP = process.env.NEXT_PUBLIC_SALES_WHATSAPP;

type Fields = {
  name: string;
  restaurantName: string;
  city: string;
  phone: string;
  dailyOrdersRange: string;
  planInterest: '' | PlanInterest;
  message: string;
  website: string; // honeypot: invisible para personas
};

const EMPTY: Fields = {
  name: '',
  restaurantName: '',
  city: '',
  phone: '',
  dailyOrdersRange: '',
  planInterest: '',
  message: '',
  website: '',
};

const inputClass =
  'mt-1.5 block w-full min-h-12 rounded-xl border border-slate-300 bg-white px-4 text-base text-slate-900 placeholder:text-slate-400 shadow-sm transition focus:border-emerald-500 focus:outline-none focus:ring-4 focus:ring-emerald-500/15';
const labelClass = 'block text-sm font-semibold text-slate-800';

/** Formulario "Solicitar demostración" (POST /api/public/leads) */
export function LeadForm() {
  const [fields, setFields] = useState<Fields>(EMPTY);
  const [status, setStatus] = useState<'idle' | 'sending' | 'sent'>('idle');
  const [error, setError] = useState<string | null>(null);
  const [sentName, setSentName] = useState('');

  // "Cotizar Plan Plus/Pro" preselecciona el interés
  useEffect(() => {
    const onPlan = (event: Event) => {
      const plan = (event as CustomEvent<PlanInterest>).detail;
      if (plan === 'PLUS' || plan === 'PRO') setFields((prev) => ({ ...prev, planInterest: plan }));
    };
    window.addEventListener(PLAN_INTEREST_EVENT, onPlan);
    return () => window.removeEventListener(PLAN_INTEREST_EVENT, onPlan);
  }, []);

  const set = <K extends keyof Fields>(key: K) => (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setFields((prev) => ({ ...prev, [key]: event.target.value }));

  const onSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (status === 'sending') return;
    setError(null);
    setStatus('sending');
    try {
      const res = await fetch('/api/public/leads', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: fields.name,
          restaurantName: fields.restaurantName,
          city: fields.city,
          phone: fields.phone,
          dailyOrdersRange: fields.dailyOrdersRange || undefined,
          planInterest: fields.planInterest || undefined,
          message: fields.message.trim() || undefined,
          source: leadSourceFromSearch(window.location.search),
          website: fields.website || undefined,
        }),
      });
      if (!res.ok) {
        if (res.status === 429) throw new Error('Recibimos varias solicitudes seguidas. Espera unos minutos e inténtalo de nuevo.');
        const body = (await res.json().catch(() => null)) as { message?: string | string[] } | null;
        const msg = Array.isArray(body?.message) ? body.message[0] : body?.message;
        throw new Error(res.status === 400 && msg ? msg : 'No pudimos enviar tu solicitud. Inténtalo de nuevo en un momento.');
      }
      setSentName(fields.name.trim().split(/\s+/)[0] ?? '');
      setFields(EMPTY);
      setStatus('sent');
    } catch (err) {
      setError(err instanceof TypeError ? 'Sin conexión. Revisa tu internet e inténtalo de nuevo.' : (err as Error).message);
      setStatus('idle');
    }
  };

  if (status === 'sent') {
    const salesLink = whatsappLink(
      SALES_WHATSAPP,
      '¡Hola equipo KobePOS! 👋 Acabo de pedir una demostración desde la página y quisiera agendarla.',
    );
    return (
      <div role="status" className="rounded-3xl border border-emerald-200 bg-white p-8 text-center shadow-xl shadow-emerald-900/5 sm:p-10">
        <CheckCircle2 className="mx-auto h-14 w-14 text-emerald-500" aria-hidden />
        <h3 className="mt-4 text-2xl font-black tracking-tight text-slate-900">
          ¡Gracias{sentName ? `, ${sentName}` : ''}! Recibimos tu solicitud
        </h3>
        <p className="mx-auto mt-3 max-w-md text-base leading-relaxed text-slate-600">
          Un asesor de KobePOS te escribirá por WhatsApp muy pronto para agendar tu demostración gratuita.
        </p>
        {salesLink && (
          <a
            href={salesLink}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-6 inline-flex min-h-12 items-center justify-center gap-2 rounded-2xl bg-[#25D366] px-6 text-base font-bold text-white shadow-lg shadow-emerald-600/20 transition hover:brightness-105"
          >
            <MessageCircle className="h-5 w-5" aria-hidden /> Escríbenos ya por WhatsApp
          </a>
        )}
        <button
          type="button"
          onClick={() => setStatus('idle')}
          className="mt-4 block w-full text-sm font-semibold text-slate-500 underline-offset-4 hover:text-slate-700 hover:underline"
        >
          Enviar otra solicitud
        </button>
      </div>
    );
  }

  const sending = status === 'sending';

  return (
    <form
      onSubmit={onSubmit}
      className="relative rounded-3xl border border-slate-200 bg-white p-6 shadow-xl shadow-slate-900/5 sm:p-8"
      aria-describedby={error ? 'lead-error' : undefined}
    >
      <div className="grid gap-5 sm:grid-cols-2">
        <div>
          <label htmlFor="lead-name" className={labelClass}>
            Tu nombre
          </label>
          <input id="lead-name" name="name" required minLength={2} maxLength={80} autoComplete="name" value={fields.name} onChange={set('name')} className={inputClass} placeholder="Ej. Laura Gómez" />
        </div>
        <div>
          <label htmlFor="lead-restaurant" className={labelClass}>
            Nombre de tu restaurante
          </label>
          <input id="lead-restaurant" name="restaurantName" required minLength={2} maxLength={120} autoComplete="organization" value={fields.restaurantName} onChange={set('restaurantName')} className={inputClass} placeholder="Ej. La Esquina del Sabor" />
        </div>
        <div>
          <label htmlFor="lead-city" className={labelClass}>
            Ciudad
          </label>
          <input id="lead-city" name="city" required minLength={2} maxLength={80} autoComplete="address-level2" value={fields.city} onChange={set('city')} className={inputClass} placeholder="Ej. Barranquilla" />
        </div>
        <div>
          <label htmlFor="lead-phone" className={labelClass}>
            Número de WhatsApp
          </label>
          <input
            id="lead-phone"
            name="phone"
            type="tel"
            inputMode="tel"
            required
            minLength={7}
            maxLength={22}
            pattern="\+?[\d\s\(\)\.\-]{7,22}"
            title="Escribe un número de WhatsApp válido, por ejemplo 300 123 4567"
            autoComplete="tel"
            value={fields.phone}
            onChange={set('phone')}
            className={inputClass}
            placeholder="Ej. 300 123 4567"
          />
        </div>
        <div>
          <label htmlFor="lead-orders" className={labelClass}>
            Pedidos aproximados al día
          </label>
          <select id="lead-orders" name="dailyOrdersRange" value={fields.dailyOrdersRange} onChange={set('dailyOrdersRange')} className={inputClass}>
            <option value="">Selecciona una opción</option>
            {DAILY_ORDER_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="lead-plan" className={labelClass}>
            Plan de interés <span className="font-normal text-slate-500">(opcional)</span>
          </label>
          <select id="lead-plan" name="planInterest" value={fields.planInterest} onChange={set('planInterest')} className={inputClass}>
            <option value="">Aún no lo sé</option>
            <option value="PLUS">Plan Plus</option>
            <option value="PRO">Plan Pro</option>
          </select>
        </div>
        <div className="sm:col-span-2">
          <label htmlFor="lead-message" className={labelClass}>
            ¿Qué te gustaría mejorar? <span className="font-normal text-slate-500">(opcional)</span>
          </label>
          <textarea
            id="lead-message"
            name="message"
            rows={3}
            maxLength={1000}
            value={fields.message}
            onChange={set('message')}
            className={`${inputClass} min-h-24 resize-y py-3`}
            placeholder="Ej. Que las mesas pidan por QR y tener control de los domicilios"
          />
        </div>
        {/* Honeypot: fuera de la vista y del teclado; si llega con texto, el backend no lo guarda */}
        <div aria-hidden className="absolute -left-[9999px] h-px w-px overflow-hidden">
          <label htmlFor="lead-website">Sitio web</label>
          <input id="lead-website" name="website" type="text" tabIndex={-1} autoComplete="off" value={fields.website} onChange={set('website')} />
        </div>
      </div>

      {error && (
        <p id="lead-error" role="alert" className="mt-5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-700">
          {error}
        </p>
      )}

      <button
        type="submit"
        disabled={sending}
        className="mt-6 inline-flex min-h-14 w-full items-center justify-center gap-2 rounded-2xl bg-emerald-600 px-6 text-lg font-bold text-white shadow-lg shadow-emerald-600/25 transition hover:bg-emerald-500 disabled:cursor-wait disabled:opacity-70"
      >
        {sending ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> : <Send className="h-5 w-5" aria-hidden />}
        {sending ? 'Enviando…' : 'Solicitar demostración gratis'}
      </button>
      <p className="mt-3 text-center text-xs text-slate-500">Sin compromiso. Solo usamos tus datos para contactarte sobre KobePOS.</p>
    </form>
  );
}
