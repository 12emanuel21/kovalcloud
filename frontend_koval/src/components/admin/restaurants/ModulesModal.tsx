'use client';

import React, { useEffect, useState } from 'react';
import { Loader2, X } from 'lucide-react';
import { API_URL, apiErrorMessage, authHeaders } from '@/lib/admin/api';
import { PLAN_LABELS, resolvePlanTier } from '@/lib/admin/plan';
import { FEATURES, FEATURE_HINTS, FEATURE_LABELS, forgetPlanFeatures, normalizeFeatures, type FeatureMap } from '@/lib/plan-features';
import type { AdminRestaurant } from '../types';

interface Props {
  restaurant: AdminRestaurant;
  token: string | null;
  onClose: () => void;
  onSaved: (patch: Pick<AdminRestaurant, 'planTier' | 'enabledFeatures'>) => void;
}

/** Modal "Módulos": enciende o apaga funciones puntuales del local (sobre las de su plan) */
export default function ModulesModal({ restaurant, token, onClose, onSaved }: Props) {
  // Módulos efectivos del local: GET /restaurants/:id/features (SUPERADMIN pasa)
  const [current, setCurrent] = useState<FeatureMap | null>(null);
  const [draft, setDraft] = useState<FeatureMap | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const overrides = restaurant.enabledFeatures ?? {};
  const changed = current && draft ? FEATURES.filter((feature) => draft[feature] !== current[feature]) : [];

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => {
    let cancelled = false;
    fetch(`${API_URL}/restaurants/${encodeURIComponent(restaurant.id)}/features`, { cache: 'no-store', headers: authHeaders(token) })
      .then(async (res) => {
        if (!res.ok) throw new Error(await apiErrorMessage(res, 'No se pudieron cargar los módulos'));
        return (await res.json()) as { features?: unknown };
      })
      .then((data) => {
        if (cancelled) return;
        const features = normalizeFeatures(data.features);
        setCurrent(features);
        setDraft(features);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'No se pudieron cargar los módulos');
      });
    return () => {
      cancelled = true;
    };
  }, [restaurant.id, token]);

  const save = async () => {
    if (!draft) return;
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`${API_URL}/superadmin/restaurants/${restaurant.id}/plan`, {
        method: 'PATCH',
        headers: authHeaders(token, true),
        body: JSON.stringify({ enabledFeatures: Object.fromEntries(changed.map((feature) => [feature, draft[feature]])) }),
      });
      if (!res.ok) throw new Error(await apiErrorMessage(res, 'No se pudieron guardar los módulos'));
      const saved = await res.json();
      forgetPlanFeatures(restaurant.id);
      onSaved({ planTier: saved.planTier, enabledFeatures: saved.featureOverrides });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudieron guardar los módulos');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-0 sm:items-center sm:p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Módulos de ${restaurant.name}`}
        className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-t-2xl border border-zinc-800 bg-zinc-950 p-5 sm:rounded-2xl"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-white">Módulos de {restaurant.name}</h2>
            <p className="text-xs text-zinc-400">Plan {PLAN_LABELS[resolvePlanTier(restaurant.planTier)]}. Los cambios aplican solo a este local.</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Cerrar" className="flex h-11 w-11 items-center justify-center rounded-lg text-zinc-400 hover:bg-zinc-800 hover:text-white">
            <X className="h-5 w-5" />
          </button>
        </div>
        {!draft ? (
          <div className="mt-6 flex justify-center py-6 text-zinc-400">{error ? null : <Loader2 className="h-5 w-5 animate-spin" aria-label="Cargando módulos" />}</div>
        ) : (
          <ul className="mt-4 divide-y divide-zinc-800 rounded-xl border border-zinc-800">
            {FEATURES.map((feature) => (
              <li key={feature} className="flex items-center justify-between gap-3 px-4 py-3">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-white">
                    {FEATURE_LABELS[feature]}
                    {typeof overrides[feature] === 'boolean' && <span className="ml-2 text-[10px] font-bold text-violet-300">PERSONALIZADO</span>}
                  </p>
                  <p className="text-xs text-zinc-500">{FEATURE_HINTS[feature]}</p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={draft[feature]}
                  aria-label={FEATURE_LABELS[feature]}
                  onClick={() => setDraft((prev) => (prev ? { ...prev, [feature]: !prev[feature] } : prev))}
                  className={`relative inline-flex h-8 w-14 shrink-0 items-center rounded-full border transition ${draft[feature] ? 'border-emerald-400 bg-emerald-500' : 'border-zinc-600 bg-zinc-700'}`}
                >
                  <span className={`inline-block h-6 w-6 rounded-full bg-white shadow transition-transform ${draft[feature] ? 'translate-x-7' : 'translate-x-1'}`} />
                </button>
              </li>
            ))}
          </ul>
        )}
        {current?.stockTracking && draft && !draft.stockTracking && (
          <p className="mt-3 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
            Al apagar Stock diario, todos los productos de este local quedan sin control de unidades (ninguno queda bloqueado como agotado).
          </p>
        )}
        {error && (
          <p role="alert" className="mt-3 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-sm text-rose-300">
            {error}
          </p>
        )}
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" onClick={onClose} className="min-h-11 rounded-lg border border-zinc-700 px-4 text-sm font-semibold text-zinc-300 hover:text-white">
            Cancelar
          </button>
          <button
            type="button"
            onClick={save}
            disabled={saving || changed.length === 0}
            className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-violet-600 px-4 text-sm font-bold text-white hover:bg-violet-500 disabled:opacity-50"
          >
            {saving && <Loader2 className="h-4 w-4 animate-spin" />}
            Guardar módulos
          </button>
        </div>
      </div>
    </div>
  );
}
