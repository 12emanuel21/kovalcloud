import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { Prisma, Role } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { AdminUsersService } from './admin-users.service';

describe('AdminUsersService', () => {
  let prisma: any;
  let gateway: { disconnectUser: jest.Mock; moveUserToBranch: jest.Mock };
  let twoFactor: { assertSudo: jest.Mock };
  let service: AdminUsersService;
  let target: any;
  const sudo = { user: { id: 'sa-1', isTwoFactorEnabled: false } } as any;

  beforeEach(() => {
    target = { id: 'u-1', email: 'a@x.co', role: Role.KITCHEN, isActive: true, restaurantId: 'r-1' };
    prisma = {
      user: {
        findUnique: jest.fn().mockImplementation(async () => target),
        findFirst: jest.fn().mockResolvedValue(null),
        findMany: jest.fn().mockResolvedValue([]),
        count: jest.fn().mockResolvedValue(0),
        update: jest.fn().mockImplementation(async ({ data }) => ({ id: 'u-1', ...data })),
      },
      branch: { findFirst: jest.fn().mockResolvedValue({ id: 'b-1' }) },
      $transaction: jest.fn().mockImplementation(async (ops: any) => (typeof ops === 'function' ? ops(prisma) : Promise.all(ops))),
    };
    gateway = { disconnectUser: jest.fn(), moveUserToBranch: jest.fn() };
    twoFactor = { assertSudo: jest.fn() };
    service = new AdminUsersService(prisma, gateway as any, twoFactor as any);
  });

  it('list: pagina, busca en usuario y restaurante y usa select sin secretos', async () => {
    const res = await service.list({ search: 'ana', page: 2, limit: 10, role: Role.OWNER });
    const args = prisma.user.findMany.mock.calls[0][0];
    expect(args.skip).toBe(10);
    expect(args.take).toBe(10);
    expect(args.where.role).toBe(Role.OWNER);
    expect(args.where.OR).toHaveLength(4);
    expect(args.select).not.toHaveProperty('password');
    expect(args.select).not.toHaveProperty('twoFactorSecret');
    expect(res).toMatchObject({ total: 0, page: 2, limit: 10 });
  });

  it('update: exige sudo con 2FA activo', async () => {
    await service.update('sa-1', 'u-1', { name: 'N' }, { user: { id: 'sa-1', isTwoFactorEnabled: true } } as any);
    expect(twoFactor.assertSudo).toHaveBeenCalled();
  });

  it('update: usuario inexistente -> 404', async () => {
    target = null;
    await expect(service.update('sa-1', 'u-1', { name: 'N' }, sudo)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('update: no asigna SUPERADMIN ni cambia el rol de un SUPERADMIN', async () => {
    await expect(service.update('sa-1', 'u-1', { role: Role.SUPERADMIN }, sudo)).rejects.toBeInstanceOf(BadRequestException);
    target = { ...target, id: 'sa-2', role: Role.SUPERADMIN, restaurantId: null };
    await expect(service.update('sa-1', 'sa-2', { role: Role.OWNER }, sudo)).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.user.update).not.toHaveBeenCalled();
  });

  it('update: no se desactiva a sí mismo ni al último SUPERADMIN activo', async () => {
    target = { ...target, id: 'sa-1', role: Role.SUPERADMIN, restaurantId: null };
    await expect(service.update('sa-1', 'sa-1', { isActive: false }, sudo)).rejects.toThrow('propia cuenta');
    target = { ...target, id: 'sa-2' };
    await expect(service.update('sa-1', 'sa-2', { isActive: false }, sudo)).rejects.toThrow('último SUPERADMIN');
  });

  it('update: desactivar cierra sus sockets', async () => {
    await service.update('sa-1', 'u-1', { isActive: false }, sudo);
    expect(gateway.disconnectUser).toHaveBeenCalledWith('u-1');
  });

  it('update: sede de otro restaurante o inactiva -> 400 (se filtra por restaurante y activa)', async () => {
    prisma.branch.findFirst.mockResolvedValue(null);
    await expect(service.update('sa-1', 'u-1', { branchId: 'b-9' }, sudo)).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.branch.findFirst.mock.calls[0][0].where).toEqual({ id: 'b-9', restaurantId: 'r-1', isActive: true });
  });

  it('update: cambio de sede de cocina mueve el KDS; sede solo para KITCHEN', async () => {
    await service.update('sa-1', 'u-1', { branchId: 'b-1' }, sudo);
    expect(gateway.moveUserToBranch).toHaveBeenCalledWith('u-1', 'b-1');
    target = { ...target, role: Role.OWNER };
    await expect(service.update('sa-1', 'u-1', { branchId: 'b-1' }, sudo)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('update: KITCHEN -> OWNER limpia la sede y cierra sesiones', async () => {
    await service.update('sa-1', 'u-1', { role: Role.OWNER }, sudo);
    expect(prisma.user.update.mock.calls[0][0].data).toEqual({ role: Role.OWNER, roleProfileId: expect.any(String), branchId: null }); // perfil admin del sistema
    expect(gateway.disconnectUser).toHaveBeenCalledWith('u-1', expect.stringContaining('rol'));
  });

  it('update: email duplicado -> 409 (chequeo previo y P2002)', async () => {
    prisma.user.findFirst.mockResolvedValue({ id: 'otro' });
    await expect(service.update('sa-1', 'u-1', { email: 'b@x.co' }, sudo)).rejects.toBeInstanceOf(ConflictException);
    prisma.user.findFirst.mockResolvedValue(null);
    prisma.user.update.mockRejectedValue(new Prisma.PrismaClientKnownRequestError('dup', { code: 'P2002', clientVersion: 'x' }));
    await expect(service.update('sa-1', 'u-1', { email: 'b@x.co' }, sudo)).rejects.toBeInstanceOf(ConflictException);
  });

  it('update: sin campos -> 400', async () => {
    await expect(service.update('sa-1', 'u-1', {}, sudo)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('resetPassword: hashea, marca el cambio, cierra sesiones y rechaza al propio SUPERADMIN', async () => {
    await expect(service.resetPassword('sa-1', 'sa-1', 'temporal123', sudo)).rejects.toBeInstanceOf(BadRequestException);
    expect(await service.resetPassword('sa-1', 'u-1', 'temporal123', sudo)).toEqual({ ok: true });
    const { data } = prisma.user.update.mock.calls[0][0];
    expect(await bcrypt.compare('temporal123', data.password)).toBe(true);
    expect(data.passwordChangedAt).toBeInstanceOf(Date);
    expect(gateway.disconnectUser).toHaveBeenCalledWith('u-1', expect.any(String));
  });
});

describe('AdminUsersService: perfiles (roleProfileId)', () => {
  const sudo = { user: { id: 'sa-1', isTwoFactorEnabled: false } } as any;
  let prisma: any;
  let gateway: { disconnectUser: jest.Mock; moveUserToBranch: jest.Mock; refreshUserRooms: jest.Mock };
  let service: AdminUsersService;
  const UUID = '11111111-1111-4111-8111-111111111111';

  beforeEach(() => {
    prisma = {
      user: {
        findUnique: jest.fn().mockResolvedValue({ id: 't', email: 't@x.co', role: 'KITCHEN', isActive: true, restaurantId: 'r-1' }),
        update: jest.fn().mockResolvedValue({ id: 't' }),
      },
      roleProfile: { findUnique: jest.fn().mockResolvedValue({ id: UUID, baseRole: 'KITCHEN' }) },
    };
    gateway = { disconnectUser: jest.fn(), moveUserToBranch: jest.fn(), refreshUserRooms: jest.fn() };
    service = new AdminUsersService(prisma, gateway as any, { assertSudo: jest.fn() } as any);
  });

  it('mismo baseRole: asigna el perfil y recalcula salas sin cerrar sesión', async () => {
    await service.update('sa-1', 't', { roleProfileId: UUID } as any, sudo);
    expect(prisma.user.update.mock.calls[0][0].data).toMatchObject({ role: 'KITCHEN', roleProfileId: UUID });
    expect(gateway.refreshUserRooms).toHaveBeenCalledWith(['t']);
    expect(gateway.disconnectUser).not.toHaveBeenCalled();
  });

  it('cambia el baseRole: desconecta al usuario', async () => {
    prisma.roleProfile.findUnique.mockResolvedValue({ id: UUID, baseRole: 'OWNER' });
    await service.update('sa-1', 't', { roleProfileId: UUID } as any, sudo);
    expect(gateway.disconnectUser).toHaveBeenCalledWith('t', expect.any(String));
  });

  it('role incoherente con el perfil: 400 sin escribir', async () => {
    await expect(service.update('sa-1', 't', { roleProfileId: UUID, role: 'OWNER' } as any, sudo)).rejects.toThrow('no coincide');
    expect(prisma.user.update).not.toHaveBeenCalled();
  });

  it('perfil con baseRole OWNER no admite sede', async () => {
    prisma.roleProfile.findUnique.mockResolvedValue({ id: UUID, baseRole: 'OWNER' });
    await expect(service.update('sa-1', 't', { roleProfileId: UUID, branchId: UUID } as any, sudo)).rejects.toThrow('sede');
  });
});
