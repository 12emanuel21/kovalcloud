import { readFileSync, readdirSync } from 'fs';
import { join } from 'path';
import { Role } from '@prisma/client';
import { ALL_PERMISSION_KEYS, groupedCatalog, isPermissionKey, PERMISSIONS } from './permissions.catalog';
import { SYSTEM_PROFILES } from './system-profiles';

describe('catálogo de permisos', () => {
  it('keys únicas y agrupadas sin perder ninguna', () => {
    expect(new Set(ALL_PERMISSION_KEYS).size).toBe(PERMISSIONS.length);
    const grouped = groupedCatalog().flatMap((g) => g.permissions.map((p) => p.key));
    expect(grouped.sort()).toEqual([...ALL_PERMISSION_KEYS].sort());
  });

  it('isPermissionKey solo acepta keys del catálogo', () => {
    expect(isPermissionKey('pos.use')).toBe(true);
    expect(isPermissionKey('nope')).toBe(false);
    expect(isPermissionKey(5)).toBe(false);
  });

  it('requiredFeature expuesto en el catálogo agrupado', () => {
    const all = groupedCatalog().flatMap((g) => g.permissions) as { key: string; requiredFeature?: string }[];
    expect(all.find((p) => p.key === 'reports.view')?.requiredFeature).toBe('analytics');
    expect(all.find((p) => p.key === 'orders.view')?.requiredFeature).toBeUndefined();
  });
});

describe('perfiles del sistema', () => {
  it('permisos válidos; solo admin es OWNER; todo el catálogo en admin', () => {
    for (const p of SYSTEM_PROFILES) expect(p.permissions.every(isPermissionKey)).toBe(true);
    expect(SYSTEM_PROFILES.filter((p) => p.baseRole === Role.OWNER).map((p) => p.slug)).toEqual(['admin']);
    expect(SYSTEM_PROFILES[0].permissions).toEqual(ALL_PERMISSION_KEYS);
  });

  it('la migración inserta los mismos ids y permisos', () => {
    const dir = join(__dirname, '../../prisma/migrations');
    const folder = readdirSync(dir).find((f) => f.endsWith('_role_profiles'))!;
    const sql = readFileSync(join(dir, folder, 'migration.sql'), 'utf8');
    for (const p of SYSTEM_PROFILES) {
      expect(sql).toContain(`'${p.id}', '${p.slug}'`);
      expect(sql).toContain(`ARRAY[${p.permissions.map((k) => `'${k}'`).join(',')}]::text[]`);
    }
  });
});
