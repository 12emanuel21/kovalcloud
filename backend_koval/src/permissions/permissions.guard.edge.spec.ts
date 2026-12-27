import { ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Role } from '@prisma/client';
import { PermissionsGuard } from './permissions.guard';
import { PERMISSIONS_KEY } from './permissions.decorator';
import { effectivePermissions } from './effective-permissions';

const ctx = (req: Record<string, unknown>) =>
  ({ getHandler: () => 'h', getClass: () => 'c', switchToHttp: () => ({ getRequest: () => req }) }) as never;

function build(required: string[] | undefined, dbUser: unknown) {
  const reflector = { getAllAndOverride: jest.fn((k: string) => (k === PERMISSIONS_KEY ? required : undefined)) } as unknown as Reflector;
  const prisma = { user: { findUnique: jest.fn().mockResolvedValue(dbUser) } };
  return { guard: new PermissionsGuard(reflector, prisma as never), prisma };
}
const plus = { planTier: 'PLUS', enabledFeatures: null };
const owner = (restaurant: unknown) => ({ role: 'OWNER', roleProfile: { slug: 'admin', permissions: ['pos.use'] }, restaurant });

describe('effectivePermissions: casos borde', () => {
  it('perfil custom con keys inventadas: solo quedan las del catálogo', () => {
    const out = effectivePermissions({ role: Role.KITCHEN, roleProfile: { slug: 'x', permissions: ['kds.view', 'root.all', '', 'orders.view'] } });
    expect(out).toEqual(['kds.view', 'orders.view']);
  });

  it('restaurante PLUS: admin pierde reports.view, inventory.manage y reservations.manage', () => {
    const out = effectivePermissions({ role: Role.OWNER, roleProfile: { slug: 'admin', permissions: [] }, features: { analytics: false, stockTracking: false, reservations: false } });
    for (const k of ['reports.view', 'inventory.manage', 'reservations.manage']) expect(out).not.toContain(k);
    expect(out).toContain('settings.edit');
  });

  it('features null/undefined no recorta nada', () => {
    expect(effectivePermissions({ role: Role.OWNER, features: null })).toContain('reports.view');
  });
});

describe('PermissionsGuard: casos borde', () => {
  it('PLUS pierde reports.view; con override enabledFeatures.analytics=true lo recupera', async () => {
    const a = build(['reports.view'], owner(plus));
    await expect(a.guard.canActivate(ctx({ user: { id: 'u' } }))).rejects.toBeInstanceOf(ForbiddenException);
    const b = build(['reports.view'], owner({ planTier: 'PLUS', enabledFeatures: { analytics: true } }));
    await expect(b.guard.canActivate(ctx({ user: { id: 'u' } }))).resolves.toBe(true);
  });

  it('PLUS: inventory.manage y reservations.manage también se niegan', async () => {
    for (const key of ['inventory.manage', 'reservations.manage']) {
      const { guard } = build([key], owner(plus));
      await expect(guard.canActivate(ctx({ user: { id: 'u' } }))).rejects.toThrow(key);
    }
  });

  it('override que apaga un módulo en PRO también recorta', async () => {
    const { guard } = build(['reports.view'], owner({ planTier: 'PRO', enabledFeatures: { analytics: false } }));
    await expect(guard.canActivate(ctx({ user: { id: 'u' } }))).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('el restaurante sale del usuario en BD, nunca de params/query/body', async () => {
    const { guard, prisma } = build(['reports.view'], owner(plus));
    const req = { user: { id: 'u1', restaurantId: 'r-propio' }, params: { restaurantId: 'r-otro' }, query: { restaurantId: 'r-otro' }, body: { restaurantId: 'r-otro' } };
    await expect(guard.canActivate(ctx(req))).rejects.toBeInstanceOf(ForbiddenException);
    const arg = prisma.user.findUnique.mock.calls[0][0];
    expect(arg.where).toEqual({ id: 'u1' });
    expect(JSON.stringify(arg)).not.toContain('r-otro');
  });

  it('exige TODOS los permisos (AND) y nombra solo los que faltan', async () => {
    const db = { role: 'KITCHEN', roleProfile: { slug: 'caja', permissions: ['pos.use', 'orders.view'] }, restaurant: { planTier: 'PRO' } };
    await expect(build(['pos.use', 'orders.view'], db).guard.canActivate(ctx({ user: { id: 'u' } }))).resolves.toBe(true);
    const err = await build(['pos.use', 'settings.edit', 'team.manage'], db).guard.canActivate(ctx({ user: { id: 'u' } })).catch((e) => e);
    expect(err).toBeInstanceOf(ForbiddenException);
    expect(err.message).toContain('(settings.edit)');
    expect(err.message).toContain('(team.manage)');
    expect(err.message).not.toContain('(pos.use)');
  });

  it('lista de permisos vacía: pasa sin consultar la BD', async () => {
    const { guard, prisma } = build([], null);
    await expect(guard.canActivate(ctx({}))).resolves.toBe(true);
    expect(prisma.user.findUnique).not.toHaveBeenCalled();
  });

  it('sin req.user o sin id: 403 sin consultar la BD', async () => {
    const { guard, prisma } = build(['pos.use'], null);
    await expect(guard.canActivate(ctx({}))).rejects.toBeInstanceOf(ForbiddenException);
    await expect(guard.canActivate(ctx({ user: {} }))).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.user.findUnique).not.toHaveBeenCalled();
  });

  it('usuario ya inexistente en BD (borrado/desactivado y limpiado): 403', async () => {
    const { guard } = build(['pos.use'], null);
    await expect(guard.canActivate(ctx({ user: { id: 'u', role: 'OWNER' } }))).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('roleProfile null: fallback OWNER->admin y KITCHEN->cocina', async () => {
    const o = build(['settings.edit'], { role: 'OWNER', roleProfile: null, restaurant: { planTier: 'PRO' } });
    await expect(o.guard.canActivate(ctx({ user: { id: 'u' } }))).resolves.toBe(true);
    const k = build(['kds.view'], { role: 'KITCHEN', roleProfile: null, restaurant: { planTier: 'PRO' } });
    await expect(k.guard.canActivate(ctx({ user: { id: 'u' } }))).resolves.toBe(true);
    const k2 = build(['pos.use'], { role: 'KITCHEN', roleProfile: null, restaurant: { planTier: 'PRO' } });
    await expect(k2.guard.canActivate(ctx({ user: { id: 'u' } }))).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('SUPERADMIN en BD pasa aunque el request diga otro rol', async () => {
    const { guard } = build(['settings.edit'], { role: 'SUPERADMIN', roleProfile: null, restaurant: null });
    await expect(guard.canActivate(ctx({ user: { id: 'u', role: 'KITCHEN' } }))).resolves.toBe(true);
  });
});
