import { BadRequestException } from '@nestjs/common';
import { Role } from '@prisma/client';
import { AdminUsersService } from './admin-users.service';
import { SYSTEM_PROFILES } from '../permissions/system-profiles';

const sudo = { user: { id: 'sa-1', isTwoFactorEnabled: false } } as any;
const CUSTOM = '22222222-2222-4222-8222-222222222222';
const idOf = (slug: string) => SYSTEM_PROFILES.find((p) => p.slug === slug)!.id;
const base = { name: 'Ana', email: 'a@x.co', password: 'Passw0rd!', restaurantId: 'r-1' };

describe('AdminUsersService.create con perfiles', () => {
  let prisma: any;
  let service: AdminUsersService;

  beforeEach(() => {
    prisma = {
      restaurant: { findUnique: jest.fn().mockResolvedValue({ id: 'r-1' }) },
      roleProfile: { findUnique: jest.fn().mockResolvedValue({ id: CUSTOM, baseRole: 'KITCHEN' }) },
      user: { findUnique: jest.fn().mockResolvedValue(null), create: jest.fn().mockResolvedValue({ id: 'u' }) },
      branch: { findFirst: jest.fn().mockResolvedValue({ id: 'b-1' }) },
    };
    service = new AdminUsersService(prisma, {} as any, { assertSudo: jest.fn() } as any);
  });

  it('perfil custom KITCHEN sin role: role KITCHEN y roleProfileId del perfil', async () => {
    await service.create({ ...base, roleProfileId: CUSTOM } as any, sudo);
    expect(prisma.user.create.mock.calls[0][0].data).toMatchObject({ role: 'KITCHEN', roleProfileId: CUSTOM, restaurantId: 'r-1' });
  });

  it('perfil inexistente -> 400 sin crear', async () => {
    prisma.roleProfile.findUnique.mockResolvedValue(null);
    await expect(service.create({ ...base, roleProfileId: CUSTOM } as any, sudo)).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.user.create).not.toHaveBeenCalled();
  });

  it('role incoherente con baseRole -> 400', async () => {
    await expect(service.create({ ...base, roleProfileId: CUSTOM, role: 'OWNER' } as any, sudo)).rejects.toThrow('no coincide');
    expect(prisma.user.create).not.toHaveBeenCalled();
  });

  it('solo role: perfil del sistema (OWNER admin, KITCHEN cocina)', async () => {
    await service.create({ ...base, role: 'OWNER' } as any, sudo);
    expect(prisma.user.create.mock.calls[0][0].data).toMatchObject({ role: 'OWNER', roleProfileId: idOf('admin') });
    await service.create({ ...base, role: 'KITCHEN' } as any, sudo);
    expect(prisma.user.create.mock.calls[1][0].data).toMatchObject({ role: 'KITCHEN', roleProfileId: idOf('cocina') });
    expect(prisma.roleProfile.findUnique).not.toHaveBeenCalled();
  });

  it('sin role ni perfil -> 400', async () => {
    await expect(service.create(base as any, sudo)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('sede con perfil de baseRole OWNER -> 400 sin crear', async () => {
    prisma.roleProfile.findUnique.mockResolvedValue({ id: CUSTOM, baseRole: 'OWNER' });
    await expect(service.create({ ...base, roleProfileId: CUSTOM, branchId: 'b-1' } as any, sudo)).rejects.toThrow('sede');
    expect(prisma.user.create).not.toHaveBeenCalled();
  });

  it('el select de respuesta incluye roleProfile y nunca secretos', async () => {
    await service.create({ ...base, role: 'OWNER' } as any, sudo);
    const { select } = prisma.user.create.mock.calls[0][0];
    expect(select.roleProfile).toEqual({ select: { id: true, slug: true, name: true, homePath: true } });
    for (const k of ['password', 'twoFactorSecret', 'twoFactorBackupCodes']) expect(select).not.toHaveProperty(k);
  });
});

describe('AdminUsersService.update con perfiles: sockets y respuesta', () => {
  let prisma: any;
  let gateway: { disconnectUser: jest.Mock; moveUserToBranch: jest.Mock; refreshUserRooms: jest.Mock };
  let service: AdminUsersService;

  beforeEach(() => {
    prisma = {
      user: {
        findUnique: jest.fn().mockResolvedValue({ id: 't', email: 't@x.co', role: Role.KITCHEN, isActive: true, restaurantId: 'r-1' }),
        update: jest.fn().mockResolvedValue({ id: 't' }),
      },
      roleProfile: { findUnique: jest.fn().mockResolvedValue({ id: CUSTOM, baseRole: 'OWNER' }) },
    };
    gateway = { disconnectUser: jest.fn(), moveUserToBranch: jest.fn(), refreshUserRooms: jest.fn() };
    service = new AdminUsersService(prisma, gateway as any, { assertSudo: jest.fn() } as any);
  });

  it('perfil con otro baseRole: role cambia, sede se limpia y se desconecta una vez', async () => {
    await service.update('sa-1', 't', { roleProfileId: CUSTOM } as any, sudo);
    expect(prisma.user.update.mock.calls[0][0].data).toMatchObject({ role: 'OWNER', roleProfileId: CUSTOM, branchId: null });
    expect(gateway.disconnectUser).toHaveBeenCalledTimes(1);
  });

  it('mismo baseRole, otro perfil: recalcula salas sin cerrar sesión; no mueve sede', async () => {
    prisma.roleProfile.findUnique.mockResolvedValue({ id: CUSTOM, baseRole: 'KITCHEN' });
    await service.update('sa-1', 't', { roleProfileId: CUSTOM } as any, sudo);
    expect(gateway.refreshUserRooms).toHaveBeenCalledWith(['t']);
    expect(gateway.disconnectUser).not.toHaveBeenCalled();
    expect(gateway.moveUserToBranch).not.toHaveBeenCalled();
  });

  it('perfil inexistente -> 400 sin escribir ni desconectar', async () => {
    prisma.roleProfile.findUnique.mockResolvedValue(null);
    await expect(service.update('sa-1', 't', { roleProfileId: CUSTOM } as any, sudo)).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.user.update).not.toHaveBeenCalled();
    expect(gateway.disconnectUser).not.toHaveBeenCalled();
  });

  it('un SUPERADMIN no admite perfil', async () => {
    prisma.user.findUnique.mockResolvedValue({ id: 'sa-2', email: 's@x.co', role: Role.SUPERADMIN, isActive: true, restaurantId: null });
    prisma.roleProfile.findUnique.mockResolvedValue({ id: CUSTOM, baseRole: 'KITCHEN' });
    await expect(service.update('sa-1', 'sa-2', { roleProfileId: CUSTOM } as any, sudo)).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.user.update).not.toHaveBeenCalled();
  });

  it('el select del update incluye roleProfile y no secretos', async () => {
    await service.update('sa-1', 't', { name: 'N' }, sudo);
    const { select } = prisma.user.update.mock.calls[0][0];
    expect(select).toHaveProperty('roleProfile');
    expect(select).not.toHaveProperty('password');
    expect(select).not.toHaveProperty('twoFactorSecret');
  });
});
