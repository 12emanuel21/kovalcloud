'use client';

import { useCallback, useMemo, useState } from 'react';
import { useAuth } from '@/context/AuthContext';
import { useSudoMode } from '@/context/SudoContext';
import { API_URL, apiErrorMessage, authHeaders } from '@/lib/admin/api';
import { ADMIN_SLUG, draftFromProfile, type RoleCreate, type RoleDraft, type RoleProfile } from './types';
import { useRoleProfiles } from './useRoleProfiles';

const withoutKey = <T,>(obj: Record<string, T>, key: string) => Object.fromEntries(Object.entries(obj).filter(([k]) => k !== key));

/** Pantalla Roles y Permisos: selección, borrador por perfil, guardar (PATCH solo cambios), crear y eliminar */
export function useAdminRoles() {
  const { token } = useAuth();
  const { sudoFetch } = useSudoMode();
  const { profiles, catalog, loading, error: loadError, reload } = useRoleProfiles();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, RoleDraft>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const selected: RoleProfile | null = useMemo(
    () => profiles.find((p) => p.id === selectedId) ?? profiles[0] ?? null,
    [profiles, selectedId],
  );
  const draft = selected ? drafts[selected.id] ?? draftFromProfile(selected) : null;

  /** Campos del borrador distintos del perfil guardado (permissions nunca para 'admin') */
  const changes = useMemo(() => {
    if (!selected || !draft) return {};
    const c: Partial<RoleDraft> = {};
    if (!selected.isSystem && draft.name.trim() !== selected.name) c.name = draft.name.trim();
    if (draft.description.trim() !== (selected.description ?? '')) c.description = draft.description.trim();
    if (draft.homePath !== selected.homePath) c.homePath = draft.homePath;
    if (selected.slug !== ADMIN_SLUG) {
      const a = [...draft.permissions].sort().join('|');
      const b = [...selected.permissions].sort().join('|');
      if (a !== b) c.permissions = draft.permissions;
    }
    return c;
  }, [selected, draft]);
  const dirty = Object.keys(changes).length > 0;

  const send = useCallback(
    async (path: string, method: string, body: unknown, fallback: string) => {
      const res = await sudoFetch(`${API_URL}${path}`, {
        method,
        headers: authHeaders(token, body !== undefined),
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      if (!res.ok) throw new Error(await apiErrorMessage(res, fallback));
      return res;
    },
    [sudoFetch, token],
  );

  const select = useCallback(
    (id: string) => {
      if (id === selected?.id) return;
      if (dirty && !window.confirm('Tienes cambios sin guardar en este perfil. ¿Descartarlos y cambiar de perfil?')) return;
      if (selected) setDrafts((d) => withoutKey(d, selected.id));
      setSelectedId(id);
      setError(null);
      setNotice(null);
    },
    [dirty, selected],
  );

  const patchDraft = useCallback(
    (partial: Partial<RoleDraft>) => {
      if (!selected || !draft) return;
      setDrafts((d) => ({ ...d, [selected.id]: { ...draft, ...partial } }));
    },
    [selected, draft],
  );

  const togglePermissions = useCallback(
    (keys: string[], on: boolean) => {
      if (!draft) return;
      const set = new Set(draft.permissions);
      keys.forEach((k) => (on ? set.add(k) : set.delete(k)));
      patchDraft({ permissions: [...set] });
    },
    [draft, patchDraft],
  );

  const discard = useCallback(() => {
    if (selected) setDrafts((d) => withoutKey(d, selected.id));
  }, [selected]);

  const save = useCallback(async () => {
    if (!selected || !dirty) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      await send(`/admin/roles/${selected.id}`, 'PATCH', changes, 'No se pudo guardar el perfil');
      discard();
      reload();
      setNotice(`Perfil "${selected.name}" actualizado.`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar el perfil');
    } finally {
      setSaving(false);
    }
  }, [selected, dirty, changes, send, discard, reload]);

  const create = useCallback(
    async (payload: RoleCreate) => {
      const res = await send('/admin/roles', 'POST', payload, 'No se pudo crear el perfil');
      const created: RoleProfile = await res.json();
      reload();
      setSelectedId(created.id);
      setNotice(`Perfil "${created.name}" creado. Marca sus permisos y guarda.`);
      return created;
    },
    [send, reload],
  );

  const remove = useCallback(async () => {
    if (!selected) return;
    setSaving(true);
    setError(null);
    try {
      await send(`/admin/roles/${selected.id}`, 'DELETE', undefined, 'No se pudo eliminar el perfil');
      discard();
      setSelectedId(null);
      reload();
      setNotice(`Perfil "${selected.name}" eliminado.`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'No se pudo eliminar el perfil');
    } finally {
      setSaving(false);
    }
  }, [selected, send, discard, reload]);

  return {
    profiles, catalog, loading, loadError, reload, selected, draft, dirty, saving,
    error, setError, notice, setNotice, select, patchDraft, togglePermissions, discard, save, create, remove,
  };
}
