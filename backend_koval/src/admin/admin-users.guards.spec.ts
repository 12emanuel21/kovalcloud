import { BadRequestException, ConflictException } from '@nestjs/common';
import { Prisma, Role } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { AdminUsersService } from './admin-users.service';

describe('AdminUsersService guardas de update y resetPassword', () => {
  let prisma: any;
  let gateway: { disconnectUser: jest.Mock; moveUserToBranch: jest.Mock };
  let twoFactor: { assertSudo: jest.Mock };
  let service: AdminUsersService;
  let target: any;
  const sudo = { user: { id: 'sa-1', isTwoFactorEnabled: false } } as any;
  const sudo2fa = { user: { id: 'sa-1', isTwoFactorEnabled: true } } as any;

  beforeEach(() => {
    target = { id: 'u-1', email: 'a@x.co', role: Role.KITCHEN, isActive: true, restaurantId: 'r-1' };
    prisma = {
      user: {
        findUnique: jest.fn().mockImplementation(async () => target),
        findFirst: jest.fn().mockResolvedValue(null),
        count: jest.fn().mockResolvedValue(0),
        update: jest.fn().mockImplementation(async ({ data }) => ({ id: target.id, ...data })),
      },
      branch: { findFirst: jest.fn().mockResolvedValue({ id: 'b-1' }) },
      $transaction: jest.fn().mockImplementation(async (cb: any) => cb(prisma)),
    };
    gateway = { disconnectUser: jest.fn(), moveUserToBranch: jest.fn() };
    twoFactor = { assertSudo: jest.fn() };
    service = new AdminUsersService(prisma, gateway as any, twoFactor as any);
  });

  const asSuper = (id: string) => (target = { ...target, id, role: Role.SUPERADMIN, restaurantId: null });

  it('auto-degradación: el SUPERADMIN no puede cambiar su propio rol', async () => {
    asSuper('sa-1');
    await expect(service.update('sa-1', 'sa-1', { role: Role.OWNER }, sudo)).rejects.toThrow('propio rol');
    expect(prisma.user.update).not.toHaveBeenCalled();
  });

  it('auto-desactivación bloqueada para cualquier cuenta propia', async () => {
    asSuper('sa-1');
    await expect(service.update('sa-1', 'sa-1', { isActive: false }, sudo)).rejects.toThrow('propia cuenta');
    expect(prisma.user.update).not.toHaveBeenCalled();
  });

  it('último SUPERADMIN activo: cuenta a los otros activos excluyendo al objetivo; con otro activo sí permite', async () => {
    asSuper('sa-2');
    await expect(service.update('sa-1', 'sa-2', { isActive: false }, sudo)).rejects.toThrow('último SUPERADMIN');
    expect(prisma.user.count.mock.calls[0][0].where).toEqual({ role: Role.SUPERADMIN, isActive: true, id: { not: 'sa-2' } });
    prisma.user.count.mockResolvedValue(1);
    await service.update('sa-1', 'sa-2', { isActive: false }, sudo);
    expect(prisma.user.update).toHaveBeenCalledTimes(1);
  });

  it('último SUPERADMIN: count y update van en una tx Serializable; si no hay otros no se actualiza ni se desconecta', async () => {
    asSuper('sa-2');
    await expect(service.update('sa-1', 'sa-2', { isActive: false }, sudo)).rejects.toThrow('último SUPERADMIN');
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(prisma.$transaction.mock.calls[0][1]).toEqual({ isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    expect(prisma.user.update).not.toHaveBeenCalled();
    expect(gateway.disconnectUser).not.toHaveBeenCalled();
  });

  it('conflicto de serialización P2034 -> 409 sin desconectar', async () => {
    asSuper('sa-2');
    prisma.$transaction.mockRejectedValue(new Prisma.PrismaClientKnownRequestError('ser', { code: 'P2034', clientVersion: 'x' }));
    await expect(service.update('sa-1', 'sa-2', { isActive: false }, sudo)).rejects.toBeInstanceOf(ConflictException);
    expect(gateway.disconnectUser).not.toHaveBeenCalled();
  });

  it('si el update en BD falla no se llama disconnectUser ni moveUserToBranch', async () => {
    prisma.user.update.mockRejectedValue(new Error('boom'));
    await expect(service.update('sa-1', 'u-1', { isActive: false }, sudo)).rejects.toThrow('boom');
    await expect(service.update('sa-1', 'u-1', { role: Role.OWNER }, sudo)).rejects.toThrow('boom');
    await expect(service.update('sa-1', 'u-1', { branchId: 'b-1' }, sudo)).rejects.toThrow('boom');
    expect(gateway.disconnectUser).not.toHaveBeenCalled();
    expect(gateway.moveUserToBranch).not.toHaveBeenCalled();
  });

  it('asignar SUPERADMIN se rechaza sin tocar la BD', async () => {
    await expect(service.update('sa-1', 'u-1', { role: Role.SUPERADMIN }, sudo)).rejects.toThrow('SUPERADMIN');
    expect(prisma.user.update).not.toHaveBeenCalled();
  });

  it('sede de otro restaurante: se consulta con el restaurantId del usuario objetivo y no se actualiza', async () => {
    prisma.branch.findFirst.mockResolvedValue(null);
    await expect(service.update('sa-1', 'u-1', { branchId: 'b-otro' }, sudo)).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.branch.findFirst.mock.calls[0][0].where).toMatchObject({ restaurantId: 'r-1', isActive: true });
    expect(prisma.user.update).not.toHaveBeenCalled();
    expect(gateway.moveUserToBranch).not.toHaveBeenCalled();
  });

  it('sede válida de KITCHEN: actualiza branchId y mueve el KDS', async () => {
    await service.update('sa-1', 'u-1', { branchId: 'b-1' }, sudo);
    expect(prisma.user.update.mock.calls[0][0].data).toEqual({ branchId: 'b-1' });
    expect(gateway.moveUserToBranch).toHaveBeenCalledWith('u-1', 'b-1');
  });

  it('pasar a OWNER limpia branchId aunque el DTO traiga sede', async () => {
    await service.update('sa-1', 'u-1', { role: Role.OWNER }, sudo);
    expect(prisma.user.update.mock.calls[0][0].data.branchId).toBeNull();
  });

  it('update: select sin password/twoFactorSecret y sin include; la respuesta no los trae', async () => {
    const res: any = await service.update('sa-1', 'u-1', { name: 'N' }, sudo);
    const args = prisma.user.update.mock.calls[0][0];
    expect(args).not.toHaveProperty('include');
    expect(args.select).toBeDefined();
    expect(JSON.stringify(args.select)).not.toMatch(/password|twoFactorSecret/i);
    expect(res).not.toHaveProperty('password');
    expect(res).not.toHaveProperty('twoFactorSecret');
  });

  it('resetPassword: no guarda la clave en claro, fija passwordChangedAt y no devuelve datos del usuario', async () => {
    const res = await service.resetPassword('sa-1', 'u-1', 'ClaveNueva123', sudo);
    const args = prisma.user.update.mock.calls[0][0];
    expect(args.data.password).not.toBe('ClaveNueva123');
    expect(await bcrypt.compare('ClaveNueva123', args.data.password)).toBe(true);
    expect(args.data.passwordChangedAt).toBeInstanceOf(Date);
    expect(args.select).toEqual({ id: true });
    expect(res).toEqual({ ok: true });
    expect(gateway.disconnectUser).toHaveBeenCalledWith('u-1', expect.any(String));
  });

  it('resetPassword: rechaza al propio SUPERADMIN antes de tocar la BD', async () => {
    await expect(service.resetPassword('sa-1', 'sa-1', 'ClaveNueva123', sudo)).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.user.findUnique).not.toHaveBeenCalled();
    expect(prisma.user.update).not.toHaveBeenCalled();
    expect(gateway.disconnectUser).not.toHaveBeenCalled();
  });

  it('con 2FA activo, assertSudo se llama antes de cualquier acceso a BD (update y reset)', async () => {
    await service.update('sa-1', 'u-1', { name: 'N' }, sudo2fa);
    expect(twoFactor.assertSudo.mock.invocationCallOrder[0]).toBeLessThan(prisma.user.findUnique.mock.invocationCallOrder[0]);
    prisma.user.findUnique.mockClear();
    await service.resetPassword('sa-1', 'u-1', 'ClaveNueva123', sudo2fa);
    expect(twoFactor.assertSudo.mock.invocationCallOrder[1]).toBeLessThan(prisma.user.findUnique.mock.invocationCallOrder[0]);
    expect(twoFactor.assertSudo).toHaveBeenCalledTimes(2);
  });

  it('si assertSudo falla no se toca la BD ni los sockets', async () => {
    twoFactor.assertSudo.mockRejectedValue(new Error('sudo'));
    await expect(service.update('sa-1', 'u-1', { name: 'N' }, sudo2fa)).rejects.toThrow('sudo');
    await expect(service.resetPassword('sa-1', 'u-1', 'ClaveNueva123', sudo2fa)).rejects.toThrow('sudo');
    expect(prisma.user.findUnique).not.toHaveBeenCalled();
    expect(prisma.user.update).not.toHaveBeenCalled();
    expect(gateway.disconnectUser).not.toHaveBeenCalled();
  });
});
