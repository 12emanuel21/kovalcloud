'use client';

import { Camera } from 'lucide-react';
import { usePermission } from '@/hooks/usePermission';

export const NO_EDIT = 'Tu perfil no puede editar el menú';

interface MenuItemActionsProps {
  imageUrl?: string | null;
  uploadingImage: boolean;
  deleting: boolean;
  onPickImage: () => void;
  onEdit: () => void;
  onDelete: () => void;
}

/** Foto, editar y eliminar plato: solo con menu.edit (el toggle de disponibilidad sigue con menu.view) */
export function MenuItemActions({ imageUrl, uploadingImage: isUploadingImage, deleting: isDeleting, onPickImage, onEdit, onDelete }: MenuItemActionsProps) {
  const canEdit = usePermission('menu.edit');
  if (!canEdit) return null;

  return (
    <div className="flex items-center gap-1">
      <button
        type="button"
        onClick={() => onPickImage()}
        disabled={isUploadingImage}
        className="p-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-slate-300 hover:text-white border border-slate-800 transition disabled:opacity-50"
        title={imageUrl ? 'Cambiar foto' : 'Subir foto'}
      >
        {isUploadingImage ? (
          <span className="block h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" />
        ) : (
          <Camera className="h-3.5 w-3.5" />
        )}
      </button>

      <button
        type="button"
        onClick={() => onEdit()}
        className="p-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-slate-300 hover:text-white border border-slate-800 transition"
        title="Editar plato"
      >
        <svg
          xmlns="http://www.w3.org/2000/svg"
          className="h-3.5 w-3.5"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" />
          <path d="m15 5 4 4" />
        </svg>
      </button>

      <button
        type="button"
        disabled={isDeleting}
        onClick={() => onDelete()}
        className="p-1.5 rounded-lg bg-slate-900 hover:bg-rose-500/10 text-slate-400 hover:text-rose-400 border border-slate-800 transition disabled:opacity-50"
        title="Eliminar plato"
      >
        {isDeleting ? (
          <svg className="animate-spin h-3.5 w-3.5 text-rose-400" viewBox="0 0 24 24" fill="none">
            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
            <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z" />
          </svg>
        ) : (
          <svg
            xmlns="http://www.w3.org/2000/svg"
            className="h-3.5 w-3.5"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M3 6h18" />
            <path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" />
            <path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" />
          </svg>
        )}
      </button>
    </div>
  );
}

/** Eliminar categoría: solo con menu.edit */
export function CategoryDeleteButton({ deleting, onDelete }: { deleting: boolean; onDelete: () => void }) {
  const canEdit = usePermission('menu.edit');
  if (!canEdit) return null;
  const isDeleting = deleting;

  return (
    <button
      type="button"
      disabled={isDeleting}
      // La categoría original: el aviso debe contar todos sus platos, no solo los filtrados
      onClick={() => onDelete()}
      className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 transition disabled:opacity-50"
      title="Eliminar categoría"
    >
      {isDeleting ? (
        <svg className="animate-spin h-4 w-4 text-rose-400" viewBox="0 0 24 24" fill="none">
          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
          <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z" />
        </svg>
      ) : (
        <svg
          xmlns="http://www.w3.org/2000/svg"
          className="h-4 w-4"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M3 6h18" />
          <path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" />
          <path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" />
        </svg>
      )}
    </button>
  );
}
