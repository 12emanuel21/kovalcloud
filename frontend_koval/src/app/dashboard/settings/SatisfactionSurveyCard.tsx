'use client';

import React, { useState } from 'react';
import { SettingsCardHeader, SettingsFeedback, settingsCardClass } from './settings-ui';
import { useRestaurantPatch, type RestaurantSettings } from './useRestaurantSettings';

/**
 * Interruptor global de la encuesta de satisfacción. Al despachar, el domiciliario (si además tiene
 * la opción habilitada en su ficha) recibe por WhatsApp la pregunta; si responde SÍ, el cliente recibe
 * su enlace para calificar de 1 a 5 estrellas.
 */
export function SatisfactionSurveyCard({
  restaurant,
  onSaved,
}: {
  restaurant: RestaurantSettings;
  onSaved: (saved: Partial<RestaurantSettings>) => void;
}) {
  const patchRestaurant = useRestaurantPatch();
  const [enabled, setEnabled] = useState(Boolean(restaurant.satisfactionSurveyEnabled));
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const toggle = async () => {
    const next = !enabled;
    setSaving(true);
    setFeedback(null);
    setEnabled(next);
    try {
      const res = await patchRestaurant({ satisfactionSurveyEnabled: next }, 'No se pudo guardar la encuesta de satisfacción');
      const saved = Boolean(res.satisfactionSurveyEnabled ?? next);
      setEnabled(saved);
      onSaved({ satisfactionSurveyEnabled: saved });
      setFeedback({
        type: 'success',
        text: saved
          ? 'Encuesta activada: la ofrecen los domiciliarios que la tengan habilitada.'
          : 'Encuesta desactivada: ningún domiciliario la ofrecerá.',
      });
    } catch (err) {
      setEnabled(!next);
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'No se pudo guardar la encuesta de satisfacción' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className={settingsCardClass}>
      <SettingsCardHeader
        title="Encuesta de satisfacción"
        description="Al entregar, el domiciliario le pregunta al cliente si quiere calificar su pedido. Si responde SÍ por WhatsApp, el cliente recibe su enlace para calificar de 1 a 5 estrellas: solo él evalúa."
        action={
          <button
            type="button"
            role="switch"
            aria-checked={enabled}
            aria-label="Activar encuesta de satisfacción"
            disabled={saving}
            onClick={toggle}
            className={`relative inline-flex h-8 w-14 shrink-0 cursor-pointer items-center rounded-full border transition disabled:opacity-60 ${
              enabled ? 'border-emerald-400 bg-emerald-500' : 'border-slate-600 bg-slate-700'
            }`}
          >
            <span className={`inline-block h-6 w-6 rounded-full bg-white shadow transition-transform ${enabled ? 'translate-x-7' : 'translate-x-1'}`} />
          </button>
        }
      />
      <div className="space-y-2 p-6">
        <SettingsFeedback feedback={feedback} />
        <p className="text-sm text-slate-300">
          <span className="font-semibold">Encuesta de satisfacción:</span>{' '}
          {enabled ? 'activada. Habilítala en cada domiciliario de la lista de abajo.' : 'desactivada.'}
        </p>
      </div>
    </section>
  );
}
