import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AdminRolesService } from './admin-roles.service';
import { slugify } from './role-profile-rules';

const sudo = { user: { id: 'sa', isTwoFactorEnabled: false } } as any;
const sudo2fa = { user: { id: 'sa', isTwoFactorEnabled: true } } as any;

describe('AdminRolesService', () => {
  let prisma: any;
  let twoFactor: { assertSudo: jest.Mock };
  let service: AdminRolesService;
  const dto = { name: 'Mesero', homePath: '/caja', permissions: ['pos.use', 'pos.use', 'orders.view'] } as any;

  let gateway: { disconnectUser: jest.Mock; refreshUserRooms: jest.Mock };

  beforeEach(() => {
    prisma = {
      roleProfile: {
        findMany: jest.fn().mockResolvedValue([]),
        findFirst: jest.fn().mockResolvedValue(null),
        findUnique: jest.fn(),
        create: jest.fn().mockImplementation(async ({ data }) => ({ id: 'p1', ...data })),
        update: jest.fn().mockImplementation(async ({ data }) => ({ id: 'p1', ...data })),
        delete: jest.fn().mockResolvedValue({ id: 'p1' }),
      },
      user: { count: jest.fn().mockResolvedValue(0), findMany: jest.fn().mockResolvedValue([{ id: 'u1' }, { id: 'u2' }]) },
    };
    gateway = { disconnectUser: jest.fn(), refreshUserRooms: jest.fn() };
    twoFactor = { assertSudo: jest.fn() };
    service = new AdminRolesService(prisma, twoFactor as any, gateway as any);
  });

  it('list: devuelve catálogo agrupado y ordena sistema primero', async () => {
    const out = await service.list();
    expect(out.catalog.length).toBeGreaterThan(0);
    expect(prisma.roleProfile.findMany.mock.calls[0][0].orderBy).toEqual([{ isSystem: 'desc' }, { name: 'asc' }]);
  });

  describe('create', () => {
    it('genera slug, dedupe permisos, baseRole KITCHEN por defecto, no sistema', async () => {
      await service.create(dto, sudo);
      expect(prisma.roleProfile.create.mock.calls[0][0].data).toMatchObject({
        slug: 'mesero', baseRole: 'KITCHEN', isSystem: false, permissions: ['pos.use', 'orders.view'],
      });
    });

    it('baseRole OWNER en perfil personalizado: 400 sin tocar la BD (se mantiene el bloqueo)', async () => {
      const err = await service.create({ ...dto, baseRole: 'OWNER' }, sudo).catch((e) => e);
      expect(err).toBeInstanceOf(BadRequestException);
      expect(err.message).toContain('KITCHEN');
      expect(prisma.roleProfile.create).not.toHaveBeenCalled();
    });

    it('permisos fuera del catálogo: 400 que los lista', async () => {
      const err = await service.create({ ...dto, permissions: ['pos.use', 'x.y', 'z'] }, sudo).catch((e) => e);
      expect(err).toBeInstanceOf(BadRequestException);
      expect(err.message).toContain('x.y, z');
      expect(prisma.roleProfile.create).not.toHaveBeenCalled();
    });

    it('nombre/slug duplicado: 409 (chequeo y P2002)', async () => {
      prisma.roleProfile.findFirst.mockResolvedValue({ id: 'x' });
      await expect(service.create(dto, sudo)).rejects.toBeInstanceOf(ConflictException);
      prisma.roleProfile.findFirst.mockResolvedValue(null);
      prisma.roleProfile.create.mockRejectedValue(new Prisma.PrismaClientKnownRequestError('dup', { code: 'P2002', clientVersion: 'x' }));
      await expect(service.create(dto, sudo)).rejects.toBeInstanceOf(ConflictException);
    });

    it('exige sudo cuando el SuperAdmin tiene 2FA', async () => {
      await service.create(dto, sudo2fa);
      expect(twoFactor.assertSudo).toHaveBeenCalledWith(sudo2fa);
    });
  });

  describe('update', () => {
    it('admin: no se pueden editar permisos', async () => {
      prisma.roleProfile.findUnique.mockResolvedValue({ id: 'p1', slug: 'admin', name: 'Administrador', isSystem: true });
      await expect(service.update('p1', { permissions: ['pos.use'] }, sudo)).rejects.toThrow('Los permisos del Administrador no se pueden recortar');
    });

    it('perfil de sistema no admin: no puede quedar vacío', async () => {
      prisma.roleProfile.findUnique.mockResolvedValue({ id: 'p1', slug: 'caja', name: 'Caja', isSystem: true });
      await expect(service.update('p1', { permissions: [] }, sudo)).rejects.toBeInstanceOf(BadRequestException);
    });

    it('cambiar permisos u homePath recalcula las salas de los usuarios del perfil sin cerrar sesión; solo el nombre no', async () => {
      prisma.roleProfile.findUnique.mockResolvedValue({ id: 'p1', slug: 'mesero', name: 'Mesero', isSystem: false });
      await service.update('p1', { name: 'Otro nombre' } as any, sudo);
      expect(gateway.refreshUserRooms).not.toHaveBeenCalled();
      await service.update('p1', { permissions: ['pos.use'] } as any, sudo);
      expect(prisma.user.findMany).toHaveBeenCalledWith({ where: { roleProfileId: 'p1' }, select: { id: true } });
      expect(gateway.refreshUserRooms).toHaveBeenCalledWith(['u1', 'u2']);
      await service.update('p1', { homePath: '/caja' } as any, sudo);
      expect(gateway.refreshUserRooms).toHaveBeenCalledTimes(2);
      expect(gateway.disconnectUser).not.toHaveBeenCalled();
    });

    it('edita nombre y permisos; slug y baseRole nunca llegan a la BD', async () => {
      prisma.roleProfile.findUnique.mockResolvedValue({ id: 'p1', slug: 'mesero', name: 'Mesero', isSystem: false });
      await service.update('p1', { name: 'Mesero 2', permissions: ['pos.use'], slug: 'hack', baseRole: 'OWNER' } as any, sudo);
      const data = prisma.roleProfile.update.mock.calls[0][0].data;
      expect(data).toMatchObject({ name: 'Mesero 2', permissions: ['pos.use'] });
      expect(data.slug).toBeUndefined();
    });

    it('inexistente: 404; cuerpo vacío: 400', async () => {
      prisma.roleProfile.findUnique.mockResolvedValue(null);
      await expect(service.update('p1', { name: 'a' }, sudo)).rejects.toBeInstanceOf(NotFoundException);
      prisma.roleProfile.findUnique.mockResolvedValue({ id: 'p1', slug: 'm', name: 'M', isSystem: false });
      await expect(service.update('p1', {}, sudo)).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('remove', () => {
    it('sistema: 409', async () => {
      prisma.roleProfile.findUnique.mockResolvedValue({ id: 'p1', slug: 'caja', name: 'Caja', isSystem: true });
      await expect(service.remove('p1', sudo)).rejects.toThrow('Los perfiles del sistema no se pueden borrar');
    });

    it('con usuarios: 409 con el conteo', async () => {
      prisma.roleProfile.findUnique.mockResolvedValue({ id: 'p1', slug: 'm', name: 'M', isSystem: false });
      prisma.user.count.mockResolvedValue(3);
      await expect(service.remove('p1', sudo)).rejects.toThrow('El perfil tiene 3 usuarios asignados; reasígnalos antes de borrarlo');
      expect(prisma.roleProfile.delete).not.toHaveBeenCalled();
    });

    it('inexistente 404; libre se borra', async () => {
      prisma.roleProfile.findUnique.mockResolvedValue(null);
      await expect(service.remove('p1', sudo)).rejects.toBeInstanceOf(NotFoundException);
      prisma.roleProfile.findUnique.mockResolvedValue({ id: 'p1', slug: 'm', name: 'M', isSystem: false });
      await expect(service.remove('p1', sudo)).resolves.toEqual({ ok: true });
    });
  });
});

describe('slugify', () => {
  it('quita tildes y símbolos', () => expect(slugify(' Cajero  Ñandú / Turno 2 ')).toBe('cajero-nandu-turno-2'));
  it('nombre sin caracteres útiles: 400', () => expect(() => slugify('!!')).toThrow(BadRequestException));
});
