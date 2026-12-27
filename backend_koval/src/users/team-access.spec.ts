import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { Role } from '@prisma/client';
import { assertCanManageTarget, assertTeamManager, type TeamManager } from './team-access';
import { ALL_PERMISSION_KEYS } from '../permissions/permissions.catalog';
import { systemProfileBySlug } from '../permissions/system-profiles';

const COCINA = { slug: 'cocina', permissions: systemProfileBySlug('cocina')!.permissions };
const CAJA = { slug: 'caja', permissions: systemProfileBySlug('caja')!.permissions };
const manager = (extra: Partial<TeamManager> = {}): TeamManager => ({
  id: 'm1',
  role: Role.KITCHEN,
  restaurantId: 'r-a',
  permissions: ['team.manage', ...COCINA.permissions],
  ...extra,
});
const target = (extra: Record<string, unknown> = {}) => ({ id: 't1', role: Role.KITCHEN, restaurantId: 'r-a', branchId: null, roleProfile: COCINA, ...extra }) as any;

describe('team-access (sin escalada con team.manage)', () => {
  it('assertTeamManager: exige team.manage; SUPERADMIN pasa', () => {
    expect(() => assertTeamManager(manager())).not.toThrow();
    expect(() => assertTeamManager(manager({ permissions: ['orders.view'] }))).toThrow(ForbiddenException);
    expect(() => assertTeamManager(manager({ permissions: undefined }))).toThrow(ForbiddenException);
    expect(() => assertTeamManager({ id: 's', role: Role.SUPERADMIN, restaurantId: null })).not.toThrow();
  });

  it('un gestor KITCHEN gestiona cuentas KITCHEN de su local con permisos iguales o menores', () => {
    expect(() => assertCanManageTarget(manager(), target())).not.toThrow();
    expect(() => assertCanManageTarget(manager({ permissions: ['team.manage', ...ALL_PERMISSION_KEYS] }), target({ roleProfile: CAJA }))).not.toThrow();
  });

  it('jamás cuentas OWNER ni SUPERADMIN, aunque el gestor tenga todos los permisos', () => {
    const god = manager({ permissions: [...ALL_PERMISSION_KEYS] });
    expect(() => assertCanManageTarget(god, target({ role: Role.OWNER, roleProfile: null }))).toThrow(ForbiddenException);
    expect(() => assertCanManageTarget(god, target({ role: Role.SUPERADMIN }))).toThrow(ForbiddenException);
  });

  it('ni a sí mismo', () => {
    expect(() => assertCanManageTarget(manager(), target({ id: 'm1' }))).toThrow(/propia cuenta/);
  });

  it('ni cuentas con más permisos que el suyo (perfil caja sobre un gestor de cocina)', () => {
    expect(() => assertCanManageTarget(manager(), target({ roleProfile: CAJA }))).toThrow(/más permisos/);
  });

  it('otro restaurante o inexistente: 404', () => {
    expect(() => assertCanManageTarget(manager(), target({ restaurantId: 'r-b' }))).toThrow(NotFoundException);
    expect(() => assertCanManageTarget(manager({ restaurantId: null }), target())).toThrow(NotFoundException);
    expect(() => assertCanManageTarget(manager(), null)).toThrow(NotFoundException);
  });

  it('con sede asignada solo gestiona cuentas de esa sede', () => {
    const scoped = manager({ branchId: 'b-1' });
    expect(() => assertCanManageTarget(scoped, target({ branchId: 'b-1' }))).not.toThrow();
    expect(() => assertCanManageTarget(scoped, target({ branchId: 'b-2' }))).toThrow(NotFoundException);
    expect(() => assertCanManageTarget(scoped, target({ branchId: null }))).toThrow(NotFoundException);
  });

  it('SUPERADMIN gestiona cualquier restaurante', () => {
    const sa: TeamManager = { id: 's', role: Role.SUPERADMIN, restaurantId: null };
    expect(() => assertCanManageTarget(sa, target({ restaurantId: 'r-z' }))).not.toThrow();
  });
});
