'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Megaphone, Pencil, Plus, Sparkles, Trash2 } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import {
  SettingsCardHeader,
  SettingsFeedback,
  primaryButtonClass,
  settingsCardClass,
  settingsHintClass,
  settingsInputClass,
  settingsLabelClass,
} from './settings-ui';

const API_URL = '/api';
const MESSAGE_MAX = 700;
type Feedback = { type: 'success' | 'error'; text: string } | null;

export type PromotionTrigger = 'ON_CATEGORY' | 'BEFORE_CONFIRM' | 'ON_GREETING';

export interface Promotion {
  id: string;
  title: string;
  messageTemplate: string;
  triggerType: PromotionTrigger;
  categoryName: string | null;
  isActive: boolean;
}

interface PromotionTemplate {
  id: string;
  name: string;
  title: string;
  triggerType: PromotionTrigger;
  messageTemplate: string;
}

interface Draft {
  id: string | null;
  title: string;
  messageTemplate: string;
  triggerType: PromotionTrigger;
  categoryName: string;
  isActive: boolean;
}

const EMPTY_DRAFT: Draft = { id: null, title: '', messageTemplate: '', triggerType: 'BEFORE_CONFIRM', categoryName: '', isActive: true };

export const TRIGGER_OPTIONS: Array<{ value: PromotionTrigger; label: string; hint: string }> = [
  { value: 'BEFORE_CONFIRM', label: 'Antes de confirmar el pedido', hint: 'Justo antes del resumen con "¿Confirmas?": el último antojo.' },
  { value: 'ON_CATEGORY', label: 'Cuando pregunten por una categoría', hint: 'Va encima del listado de esa categoría ("¿qué salchipapas tienen?").' },
  { value: 'ON_GREETING', label: 'Al saludar', hint: 'Junto al saludo y el enlace a la carta.' },
];
const triggerLabel = (trigger: PromotionTrigger) => TRIGGER_OPTIONS.find((o) => o.value === trigger)?.label ?? trigger;

/** Texto entre [corchetes] de una plantilla que falta completar */
const PLACEHOLDER = /\[[^\]\n]{1,80}\]/;

async function apiErrorMessage(res: Response, fallback: string): Promise<string> {
  const data = await res.json().catch(() => ({}));
  const message = Array.isArray(data.message) ? data.message.join('. ') : data.message;
  return message || fallback;
}

/** "*negrita*" de WhatsApp en la vista previa */
function WhatsAppText({ text }: { text: string }) {
  return (
    <>
      {text.split(/(\*[^*\n]+\*)/g).map((part, i) =>
        /^\*[^*\n]+\*$/.test(part) ? <strong key={i}>{part.slice(1, -1)}</strong> : <React.Fragment key={i}>{part}</React.Fragment>,
      )}
    </>
  );
}

/**
 * Ajustes › Promociones: mensajes "gancho" que el asistente de WhatsApp muestra una sola vez por
 * conversación (al saludar, al listar una categoría o antes de confirmar), con plantillas listas.
 */
export function PromotionsCard() {
  const { token, restaurantId } = useAuth();
  const base = restaurantId ? `${API_URL}/restaurants/${encodeURIComponent(restaurantId)}/promotions` : null;
  const [promotions, setPromotions] = useState<Promotion[] | null>(null);
  const [templates, setTemplates] = useState<PromotionTemplate[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<Feedback>(null);

  const authHeaders = useCallback(() => ({ Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }), [token]);

  useEffect(() => {
    if (!base || !token || !restaurantId) return;
    let cancelled = false;
    const headers = { Authorization: `Bearer ${token}` };
    Promise.all([
      fetch(base, { cache: 'no-store', headers }).then(async (res) => {
        if (!res.ok) throw new Error(await apiErrorMessage(res, 'No se pudieron cargar las promociones'));
        return res.json() as Promise<Promotion[]>;
      }),
      fetch(`${base}/templates`, { cache: 'no-store', headers }).then((res) => (res.ok ? (res.json() as Promise<PromotionTemplate[]>) : [])),
      fetch(`${API_URL}/categories?restaurantId=${encodeURIComponent(restaurantId)}`, { cache: 'no-store' }).then((res) =>
        res.ok ? (res.json() as Promise<Array<{ name: string }>>) : [],
      ),
    ])
      .then(([list, tpl, cats]) => {
        if (cancelled) return;
        setPromotions(list);
        setTemplates(tpl);
        setCategories([...new Set(cats.map((c) => c.name?.trim()).filter(Boolean))]);
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setPromotions([]);
          setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'No se pudieron cargar las promociones' });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [base, token, restaurantId]);

  const startFromTemplate = (template: PromotionTemplate) => {
    setFeedback(null);
    setDraft({ ...EMPTY_DRAFT, title: template.title, messageTemplate: template.messageTemplate, triggerType: template.triggerType });
  };

  const missingPlaceholder = draft ? PLACEHOLDER.test(draft.messageTemplate) : false;
  const missingCategory = draft?.triggerType === 'ON_CATEGORY' && !draft.categoryName.trim();
  const canSave = Boolean(draft && draft.title.trim().length >= 2 && draft.messageTemplate.trim().length >= 10 && !missingPlaceholder && !missingCategory);

  const save = async () => {
    if (!base || !draft) return;
    setSaving(true);
    setFeedback(null);
    const body = {
      title: draft.title.trim(),
      messageTemplate: draft.messageTemplate.trim(),
      triggerType: draft.triggerType,
      categoryName: draft.triggerType === 'ON_CATEGORY' ? draft.categoryName.trim() : null,
      isActive: draft.isActive,
    };
    try {
      const res = await fetch(draft.id ? `${base}/${draft.id}` : base, {
        method: draft.id ? 'PATCH' : 'POST',
        headers: authHeaders(),
        body: JSON.stringify(body),
      });
      if (!res.ok) throw new Error(await apiErrorMessage(res, 'No se pudo guardar la promoción'));
      const saved: Promotion = await res.json();
      setPromotions((prev) => (draft.id ? (prev ?? []).map((p) => (p.id === saved.id ? saved : p)) : [saved, ...(prev ?? [])]));
      setDraft(null);
      setFeedback({ type: 'success', text: saved.isActive ? 'Promoción guardada y activa en WhatsApp.' : 'Promoción guardada (pausada).' });
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'No se pudo guardar la promoción' });
    } finally {
      setSaving(false);
    }
  };

  const toggleActive = async (promotion: Promotion) => {
    if (!base) return;
    setBusyId(promotion.id);
    setFeedback(null);
    try {
      const res = await fetch(`${base}/${promotion.id}`, { method: 'PATCH', headers: authHeaders(), body: JSON.stringify({ isActive: !promotion.isActive }) });
      if (!res.ok) throw new Error(await apiErrorMessage(res, 'No se pudo actualizar la promoción'));
      const saved: Promotion = await res.json();
      setPromotions((prev) => (prev ?? []).map((p) => (p.id === saved.id ? saved : p)));
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'No se pudo actualizar la promoción' });
    } finally {
      setBusyId(null);
    }
  };

  const remove = async (promotion: Promotion) => {
    if (!base || !window.confirm(`¿Eliminar la promoción "${promotion.title}"?`)) return;
    setBusyId(promotion.id);
    setFeedback(null);
    try {
      const res = await fetch(`${base}/${promotion.id}`, { method: 'DELETE', headers: authHeaders() });
      if (!res.ok) throw new Error(await apiErrorMessage(res, 'No se pudo eliminar la promoción'));
      setPromotions((prev) => (prev ?? []).filter((p) => p.id !== promotion.id));
      if (draft?.id === promotion.id) setDraft(null);
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'No se pudo eliminar la promoción' });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section className={settingsCardClass}>
      <SettingsCardHeader
        title="Promociones gancho"
        description="Mensajes promocionales que el asistente de WhatsApp muestra una sola vez por conversación, en el momento justo."
        action={
          !draft && (
            <button type="button" onClick={() => { setFeedback(null); setDraft({ ...EMPTY_DRAFT }); }} className={primaryButtonClass}>
              <Plus className="h-4 w-4" /> Nueva promoción
            </button>
          )
        }
      />
      <div className="space-y-5 p-6">
        <SettingsFeedback feedback={feedback} />

        {templates.length > 0 && !draft && (
          <div>
            <p className={settingsLabelClass}>
              <Sparkles className="mr-1 inline h-3.5 w-3.5 text-amber-300" /> Plantillas listas para usar
            </p>
            <div className="grid gap-2 sm:grid-cols-2">
              {templates.map((template) => (
                <button
                  key={template.id}
                  type="button"
                  onClick={() => startFromTemplate(template)}
                  className="min-h-11 rounded-xl border border-slate-800 px-4 py-3 text-left transition hover:border-emerald-500/50 hover:bg-emerald-500/5"
                >
                  <span className="block text-sm font-semibold text-white">{template.name}</span>
                  <span className="block text-xs text-slate-400">{triggerLabel(template.triggerType)}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {draft && (
          <div className="space-y-4 rounded-xl border border-emerald-500/30 bg-slate-950/60 p-4" aria-label="Editor de promoción">
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block">
                <span className={settingsLabelClass}>Título (solo lo ves tú)</span>
                <input
                  value={draft.title}
                  maxLength={80}
                  onChange={(e) => setDraft({ ...draft, title: e.target.value })}
                  placeholder="Salchipapa + Gaseosa Gratis"
                  className={settingsInputClass}
                />
              </label>
              <label className="block">
                <span className={settingsLabelClass}>¿Cuándo la muestra el asistente?</span>
                <select
                  value={draft.triggerType}
                  onChange={(e) => setDraft({ ...draft, triggerType: e.target.value as PromotionTrigger })}
                  className={settingsInputClass}
                >
                  {TRIGGER_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
                <span className={settingsHintClass}>{TRIGGER_OPTIONS.find((o) => o.value === draft.triggerType)?.hint}</span>
              </label>
            </div>
            {draft.triggerType === 'ON_CATEGORY' && (
              <label className="block">
                <span className={settingsLabelClass}>Categoría que la dispara</span>
                <input
                  value={draft.categoryName}
                  list="promotion-categories"
                  maxLength={60}
                  onChange={(e) => setDraft({ ...draft, categoryName: e.target.value })}
                  placeholder="Salchipapas"
                  className={settingsInputClass}
                />
                <datalist id="promotion-categories">
                  {categories.map((name) => (
                    <option key={name} value={name} />
                  ))}
                </datalist>
              </label>
            )}
            <label className="block">
              <span className={settingsLabelClass}>Mensaje para el cliente</span>
              <textarea
                value={draft.messageTemplate}
                maxLength={MESSAGE_MAX}
                rows={4}
                onChange={(e) => setDraft({ ...draft, messageTemplate: e.target.value })}
                placeholder="🤩 *¡HOY ES TU DÍA DE SUERTE!* ..."
                className={`${settingsInputClass} resize-y`}
              />
              <span className={`${settingsHintClass} flex justify-between gap-3`}>
                <span className={missingPlaceholder ? 'text-amber-300' : ''}>
                  {missingPlaceholder
                    ? 'Reemplaza el texto entre [corchetes] con los datos de tu promoción.'
                    : 'Usa *asteriscos* para negrita. Los precios que se cobran siempre salen de tu menú.'}
                </span>
                <span className="shrink-0 font-mono">
                  {draft.messageTemplate.length}/{MESSAGE_MAX}
                </span>
              </span>
            </label>
            {draft.messageTemplate.trim() && (
              <div>
                <p className={settingsLabelClass}>Así lo verá el cliente</p>
                <p className="max-w-md whitespace-pre-wrap rounded-xl rounded-tl-sm bg-[#d9fdd3] px-3.5 py-2.5 text-sm text-slate-900 dark:bg-[#005c4b] dark:text-emerald-50">
                  <WhatsAppText text={draft.messageTemplate.trim()} />
                </p>
              </div>
            )}
            <label className="flex min-h-11 items-center gap-2 text-sm text-slate-300">
              <input type="checkbox" checked={draft.isActive} onChange={(e) => setDraft({ ...draft, isActive: e.target.checked })} className="h-4 w-4 accent-emerald-500" />
              Activa en WhatsApp
            </label>
            <div className="flex flex-wrap justify-end gap-2">
              <button type="button" onClick={() => setDraft(null)} className="min-h-11 rounded-lg border border-slate-700 px-4 text-sm font-semibold text-slate-300 hover:text-white">
                Cancelar
              </button>
              <button type="button" onClick={save} disabled={saving || !canSave} className={primaryButtonClass}>
                {saving ? 'Guardando...' : draft.id ? 'Guardar cambios' : 'Crear promoción'}
              </button>
            </div>
          </div>
        )}

        {promotions === null ? (
          <div className="h-16 animate-pulse rounded-xl border border-slate-800 bg-slate-950" />
        ) : promotions.length === 0 ? (
          <p className="rounded-xl border border-dashed border-slate-800 px-4 py-6 text-center text-sm text-slate-500">
            <Megaphone className="mx-auto mb-2 h-5 w-5 text-slate-600" />
            Aún no tienes promociones. Empieza con una plantilla.
          </p>
        ) : (
          <ul className="space-y-2" aria-label="Promociones">
            {promotions.map((promotion) => (
              <li key={promotion.id} className="flex flex-col gap-3 rounded-xl border border-slate-800 bg-slate-950 p-4 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-bold text-white">{promotion.title}</p>
                    <span
                      className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${
                        promotion.isActive ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300' : 'border-slate-600 bg-slate-800 text-slate-400'
                      }`}
                    >
                      {promotion.isActive ? 'Activa' : 'Pausada'}
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs text-slate-400">
                    {triggerLabel(promotion.triggerType)}
                    {promotion.triggerType === 'ON_CATEGORY' && promotion.categoryName ? ` · ${promotion.categoryName}` : ''}
                  </p>
                  <p className="mt-1 line-clamp-2 whitespace-pre-wrap text-xs text-slate-300">{promotion.messageTemplate}</p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    role="switch"
                    aria-checked={promotion.isActive}
                    aria-label={`Activar ${promotion.title}`}
                    disabled={busyId === promotion.id}
                    onClick={() => toggleActive(promotion)}
                    className={`relative inline-flex h-8 w-14 shrink-0 cursor-pointer items-center rounded-full border transition disabled:opacity-50 ${
                      promotion.isActive ? 'border-emerald-400 bg-emerald-500' : 'border-slate-600 bg-slate-700'
                    }`}
                  >
                    <span className={`inline-block h-6 w-6 rounded-full bg-white shadow transition-transform ${promotion.isActive ? 'translate-x-7' : 'translate-x-1'}`} />
                  </button>
                  <button
                    type="button"
                    aria-label={`Editar ${promotion.title}`}
                    onClick={() => {
                      setFeedback(null);
                      setDraft({ ...promotion, categoryName: promotion.categoryName ?? '' });
                    }}
                    className="flex h-11 w-11 items-center justify-center rounded-lg border border-slate-700 text-slate-300 hover:text-white"
                  >
                    <Pencil className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    aria-label={`Eliminar ${promotion.title}`}
                    disabled={busyId === promotion.id}
                    onClick={() => remove(promotion)}
                    className="flex h-11 w-11 items-center justify-center rounded-lg border border-rose-500/30 text-rose-300 hover:bg-rose-500/10 disabled:opacity-50"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
      <p className="rounded-b-2xl border-t border-slate-800 bg-slate-950/40 px-6 py-4 text-xs text-slate-500">
        Para que el asistente cobre bien una promo (ej. un combo con precio especial), créala también como producto en Gestión de Menú.
      </p>
    </section>
  );
}
