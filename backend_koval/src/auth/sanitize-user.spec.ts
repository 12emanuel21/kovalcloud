import { sanitizeUser } from './auth.service';

const base = { id: 'u', email: 'a@x.co', role: 'KITCHEN', password: 'h', twoFactorSecret: 's', passwordChangedAt: null, roleProfileId: 'p', restaurant: null };

describe('sanitizeUser: permisos y perfil', () => {
  it('con el perfil cargado agrega permissions y roleProfile resumido, sin secretos', () => {
    const out = sanitizeUser({ ...base, roleProfile: { id: 'p', slug: 'caja', name: 'Caja', homePath: '/caja', permissions: ['pos.use'], baseRole: 'KITCHEN' } } as never) as Record<string, unknown>;
    expect(out.permissions).toEqual(['pos.use']);
    expect(out.roleProfile).toEqual({ id: 'p', slug: 'caja', name: 'Caja', homePath: '/caja' });
    expect(out).not.toHaveProperty('password');
    expect(out).not.toHaveProperty('twoFactorSecret');
  });

  it('sin el perfil cargado no agrega campos nuevos (contrato anterior)', () => {
    const out = sanitizeUser(base as never) as Record<string, unknown>;
    expect(out).not.toHaveProperty('permissions');
    expect(out).not.toHaveProperty('roleProfile');
  });

  it('perfil null (sin asignar): permisos por rol y roleProfile null', () => {
    const out = sanitizeUser({ ...base, roleProfile: null } as never) as { permissions: string[]; roleProfile: null };
    expect(out.roleProfile).toBeNull();
    expect(out.permissions).toContain('kds.view');
  });
});
