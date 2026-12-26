'use client';

import React, { useState } from 'react';
import { API_URL, apiErrorMessage, authHeaders } from '@/lib/admin/api';
import { PLAN_LABELS, resolvePlanTier } from '@/lib/admin/plan';
import { forgetPlanFeatures, type PlanTier } from '@/lib/plan-features';
import type { AdminRestaurant } from '../types';

interface Props {
  restaurant: AdminRestaurant;
  token: string | null;
  onSaved: (patch: Pick<AdminRestaurant, 'planTier' | 'enabledFeatures'>) => void;
  onError: (message: string) => void;
}

/** Nivel de plan del local: PATCH /superadmin/restaurants/:id/plan con { planTier } */
export default function PlanTierSelect({ restaurant, token, onSaved, onError }: Props) {
  const [saving, setSaving] = useState(false);
  const tier = resolvePlanTier(restaurant.planTier);

  const change = async (next: PlanTier) => {
    if (next === tier) return;
    setSaving(true);
    try {
      const res = await fetch(`${API_URL}/superadmin/restaurants/${restaurant.id}/plan`, {
        method: 'PATCH',
        headers: authHeaders(token, true),
        body: JSON.stringify({ planTier: next }),
      });
      if (!res.ok) throw new Error(await apiErrorMessage(res, 'No se pudo cambiar el plan'));
      const saved = await res.json();
      forgetPlanFeatures(restaurant.id);
      onSaved({ planTier: saved.planTier, enabledFeatures: saved.featureOverrides });
    } catch (err) {
      onError(err instanceof Error ? err.message : 'No se pudo cambiar el plan');
    } finally {
      setSaving(false);
    }
  };

  return (
    <select
      aria-label={`Plan de ${restaurant.name}`}
      value={tier}
      disabled={saving}
      onChange={(e) => change(e.target.value as PlanTier)}
      className="h-10 w-28 rounded-lg border border-zinc-700 bg-zinc-950 px-2 text-sm font-semibold text-white outline-none focus:border-violet-500 disabled:opacity-50"
    >
      {(Object.keys(PLAN_LABELS) as PlanTier[]).map((value) => (
        <option key={value} value={value}>
          {PLAN_LABELS[value]}
        </option>
      ))}
    </select>
  );
}
