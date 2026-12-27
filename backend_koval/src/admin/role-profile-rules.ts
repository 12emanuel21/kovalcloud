import { BadRequestException } from '@nestjs/common';
import { ALL_PERMISSION_KEYS, isPermissionKey } from '../permissions/permissions.catalog';

/** Slug a partir de un nombre: minúsculas, sin tildes, guiones (2 a 40 caracteres) */
export function slugify(name: string): string {
  const slug = name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/g, '');
  if (slug.length < 2) throw new BadRequestException('No se pudo generar un slug válido: indica el slug manualmente');
  return slug;
}

/** Quita duplicados y rechaza (400) cualquier key fuera del catálogo, listándolas */
export function normalizePermissions(raw: readonly string[]): string[] {
  const unique = [...new Set(raw)];
  const invalid = unique.filter((k) => !isPermissionKey(k));
  if (invalid.length > 0) {
    throw new BadRequestException(`Permisos no válidos: ${invalid.join(', ')}. Válidos: ${ALL_PERMISSION_KEYS.join(', ')}`);
  }
  return unique;
}
