'use client';

import React, { useState } from 'react';
import { API_URL, apiErrorMessage, authHeaders } from '@/lib/admin/api';
import type { AdminRestaurant } from '../types';

type Field = 'estimatedDailyOrders' | 'declaredTableCount';

interface Props {
  restaurant: AdminRestaurant;
  token: string | null;
  onSaved: (patch: Pick<AdminRestaurant, Field>) => void;
  onError: (message: string) => void;
}

const FIELDS: Array<{ field: Field; label: string; title: string }> = [
  { field: 'estimatedDailyOrders', label: 'Pedidos aproximados por día', title: 'Pedidos/día (para cotizar el plan)' },
  { field: 'declaredTableCount', label: 'Mesas declaradas', title: 'Mesas declaradas por el local' },
];

/** Perfil comercial: pedidos/día estimados y mesas. PATCH /admin/restaurants/:id/profile al salir del campo (vacío = sin dato) */
export default function CommercialProfileEditor({ restaurant, token, onSaved, onError }: Props) {
  const [saving, setSaving] = useState(false);

  const save = async (field: Field, raw: string) => {
    const value = raw.trim() === '' ? null : Number(raw);
    if (value !== null && (!Number.isInteger(value) || value < 0)) return onError('Escribe un número entero (0 o más) o déjalo vacío.');
    if (value === (restaurant[field] ?? null)) return;
    setSaving(true);
    try {
      const res = await fetch(`${API_URL}/admin/restaurants/${restaurant.id}/profile`, {
        method: 'PATCH',
        headers: authHeaders(token, true),
        body: JSON.stringify({ [field]: value }),
      });
      if (!res.ok) throw new Error(await apiErrorMessage(res, `No se pudo guardar el perfil de ${restaurant.name}`));
      onSaved(await res.json());
    } catch (err) {
      onError(err instanceof Error ? err.message : 'No se pudo guardar el perfil');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex items-center justify-center gap-1.5">
      {FIELDS.map(({ field, label, title }) => (
        <input
          // Al guardar cambia el valor: la key reinicia el campo con el dato del servidor
          key={`${field}-${restaurant[field] ?? ''}`}
          type="number"
          inputMode="numeric"
          min={0}
          defaultValue={restaurant[field] ?? ''}
          placeholder="—"
          title={title}
          disabled={saving}
          onBlur={(e) => save(field, e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur();
          }}
          aria-label={`${label} de ${restaurant.name}`}
          className="h-10 w-16 rounded-lg border border-zinc-700 bg-zinc-950 px-2 text-center text-sm text-white outline-none focus:border-violet-500 disabled:opacity-50"
        />
      ))}
    </div>
  );
}
