'use client';

import React, { useState } from 'react';
import { SettingsCardFooter, SettingsCardHeader, SettingsFeedback, primaryButtonClass, settingsCardClass } from './settings-ui';
import { useRestaurantPatch, type RestaurantSettings } from './useRestaurantSettings';

export type RecommendationMode = 'AUTO' | 'MANUAL' | 'OFF';

const MODES: Array<{ value: RecommendationMode; label: string; hint: string }> = [
  {
    value: 'AUTO',
    label: 'Automático',
    hint: 'Sugiere tus productos recomendados; si no marcaste ninguno, un acompañamiento o combo que combine, o pregunta si quiere bebida.',
  },
  {
    value: 'MANUAL',
    label: 'Solo los que yo marque',
    hint: 'Sugiere únicamente los productos con "Producto recomendado por el asistente" en Gestión de Menú.',
  },
  { value: 'OFF', label: 'Desactivado', hint: 'No sugiere productos. Solo pregunta, de forma abierta, si desea una bebida.' },
];

const asMode = (value: unknown): RecommendationMode => (value === 'MANUAL' || value === 'OFF' ? value : 'AUTO');

/**
 * Ajustes › Asistente: qué productos puede sugerir el bot de WhatsApp mientras el cliente arma su
 * pedido. Siempre respeta las instrucciones especiales del local.
 */
export function RecommendationModeCard({
  restaurant,
  onSaved,
}: {
  restaurant: RestaurantSettings;
  onSaved: (saved: Partial<RestaurantSettings>) => void;
}) {
  const patchRestaurant = useRestaurantPatch();
  const [mode, setMode] = useState<RecommendationMode>(asMode(restaurant.recommendationMode));
  const [saved, setSaved] = useState<RecommendationMode>(asMode(restaurant.recommendationMode));
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const save = async () => {
    setSaving(true);
    setFeedback(null);
    try {
      const response = await patchRestaurant({ recommendationMode: mode }, 'No se pudo guardar el modo de recomendaciones');
      const next = asMode(response.recommendationMode ?? mode);
      setSaved(next);
      setMode(next);
      onSaved({ recommendationMode: next });
      setFeedback({ type: 'success', text: 'Listo: el asistente ya usa este modo.' });
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'No se pudo guardar el modo de recomendaciones' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className={settingsCardClass}>
      <SettingsCardHeader
        title="Sugerencias de productos"
        description="Qué puede sugerir el asistente de WhatsApp mientras el cliente arma su pedido. Siempre respeta tus instrucciones especiales."
      />
      <div className="space-y-3 p-6">
        <SettingsFeedback feedback={feedback} />
        <div role="radiogroup" aria-label="Modo de recomendaciones" className="grid gap-2">
          {MODES.map((option) => {
            const selected = mode === option.value;
            return (
              <button
                key={option.value}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => {
                  setMode(option.value);
                  setFeedback(null);
                }}
                className={`flex min-h-11 items-start gap-3 rounded-xl border px-4 py-3 text-left transition ${
                  selected ? 'border-emerald-500/50 bg-emerald-500/10' : 'border-slate-800 hover:border-slate-600'
                }`}
              >
                <span
                  aria-hidden
                  className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${selected ? 'border-emerald-400' : 'border-slate-500'}`}
                >
                  {selected && <span className="h-2 w-2 rounded-full bg-emerald-400" />}
                </span>
                <span>
                  <span className={`block text-sm font-semibold ${selected ? 'text-emerald-300' : 'text-white'}`}>
                    {option.label}
                    {option.value === 'AUTO' && <span className="ml-1.5 text-xs font-normal text-slate-500">(por defecto)</span>}
                  </span>
                  <span className="block text-xs text-slate-400">{option.hint}</span>
                </span>
              </button>
            );
          })}
        </div>
      </div>
      <SettingsCardFooter>
        <button type="button" onClick={save} disabled={saving || mode === saved} className={primaryButtonClass}>
          {saving ? 'Guardando...' : 'Guardar modo'}
        </button>
      </SettingsCardFooter>
    </section>
  );
}
