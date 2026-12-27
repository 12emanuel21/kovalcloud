import { Role } from '@prisma/client';
import { FEATURES } from '../plans/plan-features';
import { ALL_PERMISSION_KEYS, groupedCatalog, PERMISSION_GROUPS, PERMISSIONS } from './permissions.catalog';
import { defaultProfileIdForRole, SYSTEM_PROFILES } from './system-profiles';

describe('catálogo de permisos: integridad', () => {
  it('todas las keys son únicas, con formato modulo.accion', () => {
    const keys = PERMISSIONS.map((p) => p.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const k of keys) expect(k).toMatch(/^[a-z]+\.[a-z]+$/);
  });

  it('cada permiso tiene label no vacío y un grupo válido', () => {
    for (const p of PERMISSIONS) {
      expect(p.label.trim().length).toBeGreaterThan(0);
      expect(PERMISSION_GROUPS).toContain(p.group);
    }
  });

  it('requiredFeature, cuando existe, es un módulo real de plan-features', () => {
    for (const p of PERMISSIONS) {
      const feature = (p as { requiredFeature?: string }).requiredFeature;
      if (feature) expect(FEATURES as readonly string[]).toContain(feature);
    }
  });

  it('groupedCatalog no pierde ni duplica keys y no devuelve grupos vacíos', () => {
    const grouped = groupedCatalog();
    const keys = grouped.flatMap((g) => g.permissions.map((p) => p.key));
    expect(keys).toHaveLength(ALL_PERMISSION_KEYS.length);
    expect(new Set(keys).size).toBe(keys.length);
    expect([...keys].sort()).toEqual([...ALL_PERMISSION_KEYS].sort());
    for (const g of grouped) expect(g.permissions.length).toBeGreaterThan(0);
  });
});

describe('perfiles del sistema: coherencia con el catálogo', () => {
  const bySlug = (s: string) => SYSTEM_PROFILES.find((p) => p.slug === s)!;

  it('solo usan keys del catálogo, sin repetidas', () => {
    for (const p of SYSTEM_PROFILES) {
      expect(new Set(p.permissions).size).toBe(p.permissions.length);
      for (const k of p.permissions) expect(ALL_PERMISSION_KEYS).toContain(k);
    }
  });

  it('ids y slugs únicos', () => {
    expect(new Set(SYSTEM_PROFILES.map((p) => p.id)).size).toBe(SYSTEM_PROFILES.length);
    expect(new Set(SYSTEM_PROFILES.map((p) => p.slug)).size).toBe(SYSTEM_PROFILES.length);
  });

  it('admin tiene el catálogo completo', () => {
    expect([...bySlug('admin').permissions].sort()).toEqual([...ALL_PERMISSION_KEYS].sort());
  });

  it('caja y cocina son KITCHEN, nunca OWNER, y sin permisos de administración', () => {
    for (const slug of ['caja', 'cocina']) {
      expect(bySlug(slug).baseRole).toBe(Role.KITCHEN);
      expect(bySlug(slug).permissions).not.toContain('settings.edit');
      expect(bySlug(slug).permissions).not.toContain('team.manage');
    }
  });

  it('el perfil por defecto de cada rol: OWNER admin, KITCHEN cocina, SUPERADMIN ninguno', () => {
    expect(defaultProfileIdForRole(Role.OWNER)).toBe(bySlug('admin').id);
    expect(defaultProfileIdForRole(Role.KITCHEN)).toBe(bySlug('cocina').id);
    expect(defaultProfileIdForRole(Role.SUPERADMIN)).toBeNull();
  });
});
