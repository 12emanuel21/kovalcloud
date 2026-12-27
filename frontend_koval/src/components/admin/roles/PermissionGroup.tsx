'use client';

import type { PermissionGroupDef } from './types';

interface Props {
  group: PermissionGroupDef;
  checked: Set<string>;
  locked: boolean;
  onToggle: (keys: string[], on: boolean) => void;
}

/** Un grupo del catálogo: checkboxes + "Marcar/Desmarcar grupo" */
export default function PermissionGroup({ group, checked, locked, onToggle }: Props) {
  const keys = group.permissions.map((p) => p.key);
  const allOn = keys.every((k) => checked.has(k));
  return (
    <fieldset className="rounded-xl border border-zinc-800 p-3">
      <legend className="sr-only">{group.group}</legend>
      <div className="mb-1 flex items-center justify-between gap-3">
        <h3 className="text-sm font-bold text-white">{group.group}</h3>
        {!locked && (
          <button
            type="button"
            onClick={() => onToggle(keys, !allOn)}
            className="min-h-10 shrink-0 px-1 text-xs font-semibold text-violet-300 hover:text-violet-200"
          >
            {allOn ? 'Desmarcar grupo' : 'Marcar grupo'}
          </button>
        )}
      </div>
      <div className="grid grid-cols-1 gap-x-4 xl:grid-cols-2">
        {group.permissions.map((p) => (
          <label key={p.key} className={`flex min-h-10 items-center gap-2.5 text-sm ${locked ? 'text-zinc-500' : 'cursor-pointer text-zinc-200'}`}>
            <input
              type="checkbox"
              checked={checked.has(p.key)}
              disabled={locked}
              onChange={(e) => onToggle([p.key], e.target.checked)}
              className="h-4 w-4 shrink-0 accent-violet-500"
            />
            <span className="min-w-0">{p.label}</span>
            {p.requiredFeature && (
              <span
                className="shrink-0 rounded-full border border-zinc-700 px-1.5 py-px text-[10px] text-zinc-400"
                title={`Requiere el módulo "${p.requiredFeature}" activo en el plan del restaurante`}
              >
                Depende del plan
              </span>
            )}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
