import { ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PermissionsGuard } from './permissions.guard';
import { PERMISSIONS_KEY } from './permissions.decorator';

const ctx = (user: unknown) =>
  ({
    getHandler: () => 'h',
    getClass: () => 'c',
    switchToHttp: () => ({ getRequest: () => ({ user }) }),
  }) as never;

function build(required: string[] | undefined, dbUser: unknown) {
  const reflector = { getAllAndOverride: jest.fn((key: string) => (key === PERMISSIONS_KEY ? required : undefined)) } as unknown as Reflector;
  const prisma = { user: { findUnique: jest.fn().mockResolvedValue(dbUser) } };
  return { guard: new PermissionsGuard(reflector, prisma as never), prisma };
}

describe('PermissionsGuard', () => {
  it('sin @RequirePermissions no decide ni consulta la BD', async () => {
    const { guard, prisma } = build(undefined, null);
    await expect(guard.canActivate(ctx({ id: 'u', role: 'OWNER' }))).resolves.toBe(true);
    expect(prisma.user.findUnique).not.toHaveBeenCalled();
  });

  it('SUPERADMIN pasa siempre', async () => {
    const { guard } = build(['pos.use'], null);
    await expect(guard.canActivate(ctx({ id: 'u', role: 'SUPERADMIN' }))).resolves.toBe(true);
  });

  it('perfil con el permiso: pasa; la consulta usa el id del JWT', async () => {
    const { guard, prisma } = build(['pos.use'], {
      role: 'KITCHEN',
      roleProfile: { slug: 'caja', permissions: ['pos.use'] },
      restaurant: { planTier: 'PRO', enabledFeatures: null },
    });
    await expect(guard.canActivate(ctx({ id: 'u1', role: 'KITCHEN' }))).resolves.toBe(true);
    expect(prisma.user.findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'u1' } }));
  });

  it('sin el permiso: 403 que nombra el permiso faltante', async () => {
    const { guard } = build(['settings.edit'], { role: 'KITCHEN', roleProfile: { slug: 'caja', permissions: ['pos.use'] }, restaurant: { planTier: 'PRO' } });
    const err = await guard.canActivate(ctx({ id: 'u', role: 'KITCHEN' })).catch((e) => e);
    expect(err).toBeInstanceOf(ForbiddenException);
    expect(err.message).toContain('settings.edit');
  });

  it('permiso del perfil que el plan no incluye: 403', async () => {
    const { guard } = build(['reports.view'], { role: 'OWNER', roleProfile: null, restaurant: { planTier: 'PLUS', enabledFeatures: null } });
    await expect(guard.canActivate(ctx({ id: 'u', role: 'OWNER' }))).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('usa el rol de la BD, no el del request (cambio en vivo)', async () => {
    const { guard } = build(['settings.edit'], { role: 'KITCHEN', roleProfile: null, restaurant: { planTier: 'PRO' } });
    await expect(guard.canActivate(ctx({ id: 'u', role: 'OWNER' }))).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('usuario inexistente: 403', async () => {
    const { guard } = build(['pos.use'], null);
    await expect(guard.canActivate(ctx({ id: 'u', role: 'OWNER' }))).rejects.toBeInstanceOf(ForbiddenException);
  });
});
