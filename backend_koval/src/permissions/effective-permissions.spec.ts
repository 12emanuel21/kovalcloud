import { Role } from '@prisma/client';
import { effectivePermissions } from './effective-permissions';
import { ALL_PERMISSION_KEYS } from './permissions.catalog';
import { accessPayload } from './access-payload';

const noPlus = { analytics: false, stockTracking: false, reservations: false };

describe('effectivePermissions', () => {
  it('SUPERADMIN: todo el catálogo, sin recorte por plan', () => {
    expect(effectivePermissions({ role: Role.SUPERADMIN, features: noPlus })).toEqual([...ALL_PERMISSION_KEYS]);
  });

  it('perfil admin ignora un array guardado desactualizado', () => {
    const out = effectivePermissions({ role: Role.OWNER, roleProfile: { slug: 'admin', permissions: ['pos.use'] } });
    expect(out).toEqual([...ALL_PERMISSION_KEYS]);
  });

  it('con perfil: solo sus permisos, descartando keys fuera del catálogo y duplicadas', () => {
    const out = effectivePermissions({ role: Role.KITCHEN, roleProfile: { slug: 'mesero', permissions: ['pos.use', 'pos.use', 'viejo.permiso'] } });
    expect(out).toEqual(['pos.use']);
  });

  it('sin perfil: fallback por rol (OWNER -> todo, KITCHEN -> cocina)', () => {
    expect(effectivePermissions({ role: Role.OWNER })).toEqual([...ALL_PERMISSION_KEYS]);
    const kitchen = effectivePermissions({ role: Role.KITCHEN });
    expect(kitchen).toContain('kds.view');
    expect(kitchen).not.toContain('pos.use');
    expect(kitchen).not.toContain('settings.edit');
  });

  it('el plan recorta permisos con requiredFeature', () => {
    const owner = effectivePermissions({ role: Role.OWNER, features: noPlus });
    expect(owner).not.toContain('reports.view');
    expect(owner).not.toContain('inventory.manage');
    expect(owner).not.toContain('reservations.manage');
    expect(owner).toContain('orders.view');
    const kitchen = effectivePermissions({ role: Role.KITCHEN, features: noPlus });
    expect(kitchen).not.toContain('inventory.manage');
  });

  it('perfil sin permisos -> vacío', () => {
    expect(effectivePermissions({ role: Role.KITCHEN, roleProfile: { slug: 'x', permissions: [] } })).toEqual([]);
  });
});

describe('accessPayload', () => {
  it('resume el perfil sin exponer el array crudo', () => {
    const p = accessPayload({
      role: Role.KITCHEN,
      roleProfile: { id: 'i', slug: 'caja', name: 'Caja', homePath: '/caja', permissions: ['pos.use'] },
      restaurant: { planTier: 'PRO' },
    });
    expect(p).toEqual({ permissions: ['pos.use'], roleProfile: { id: 'i', slug: 'caja', name: 'Caja', homePath: '/caja' } });
  });

  it('sin perfil: roleProfile null y permisos por rol', () => {
    const p = accessPayload({ role: Role.OWNER, roleProfile: null, restaurant: null });
    expect(p.roleProfile).toBeNull();
    expect(p.permissions).toEqual([...ALL_PERMISSION_KEYS]);
  });
});
