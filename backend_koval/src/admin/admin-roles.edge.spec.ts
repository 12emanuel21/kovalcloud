import 'reflect-metadata';
import { BadRequestException, ConflictException, ForbiddenException, ValidationPipe } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { AdminRolesService } from './admin-roles.service';
import { CreateRoleProfileDto, UpdateRoleProfileDto } from './dto/role-profile.dto';

const sudo2fa = { user: { id: 'sa', isTwoFactorEnabled: true } } as any;
const sudo = { user: { id: 'sa', isTwoFactorEnabled: false } } as any;
const p = (code: string) => new Prisma.PrismaClientKnownRequestError('x', { code, clientVersion: 'x' });
const valid = { name: 'Mesero', homePath: '/caja', permissions: ['pos.use'] };

async function errorsOf(cls: any, plain: Record<string, unknown>) {
  const errors = await validate(plainToInstance(cls, plain) as object);
  return errors.map((e) => e.property);
}

describe('DTO de perfiles', () => {
  it('create válido pasa; baseRole SUPERADMIN, homePath fuera de lista y slug inválido fallan', async () => {
    expect(await errorsOf(CreateRoleProfileDto, valid)).toEqual([]);
    expect(await errorsOf(CreateRoleProfileDto, { ...valid, baseRole: 'SUPERADMIN' })).toEqual(['baseRole']);
    expect(await errorsOf(CreateRoleProfileDto, { ...valid, homePath: '/admin' })).toEqual(['homePath']);
    expect(await errorsOf(CreateRoleProfileDto, { ...valid, slug: 'Con Espacio' })).toEqual(['slug']);
  });

  it('create: nombre vacío/solo espacios, enorme, permisos no-array o enormes fallan', async () => {
    expect(await errorsOf(CreateRoleProfileDto, { ...valid, name: '   ' })).toEqual(['name']);
    expect(await errorsOf(CreateRoleProfileDto, { ...valid, name: 'a'.repeat(61) })).toEqual(['name']);
    expect(await errorsOf(CreateRoleProfileDto, { ...valid, permissions: 'pos.use' })).toEqual(['permissions']);
    expect(await errorsOf(CreateRoleProfileDto, { ...valid, permissions: Array(101).fill('pos.use') })).toEqual(['permissions']);
    expect(await errorsOf(CreateRoleProfileDto, { ...valid, permissions: [1] })).toEqual(['permissions']);
    expect(await errorsOf(CreateRoleProfileDto, { ...valid, description: 'a'.repeat(201) })).toEqual(['description']);
  });

  it('update: campos opcionales; homePath inválido y permissions=null fallan', async () => {
    expect(await errorsOf(UpdateRoleProfileDto, {})).toEqual([]);
    expect(await errorsOf(UpdateRoleProfileDto, { homePath: '/x' })).toEqual(['homePath']);
    expect(await errorsOf(UpdateRoleProfileDto, { permissions: null })).toEqual(['permissions']);
    expect(await errorsOf(UpdateRoleProfileDto, { name: '' })).toEqual(['name']);
  });

  it('ValidationPipe whitelist: slug y baseRole del body de PATCH se descartan', async () => {
    const pipe = new ValidationPipe({ whitelist: true, transform: true });
    const out: any = await pipe.transform({ name: 'Nuevo', slug: 'hack', baseRole: 'OWNER', isSystem: true }, { type: 'body', metatype: UpdateRoleProfileDto });
    expect(out).toEqual({ name: 'Nuevo' });
    expect(out.slug).toBeUndefined();
    expect(out.baseRole).toBeUndefined();
  });
});

describe('AdminRolesService: bordes', () => {
  let prisma: any;
  let twoFactor: { assertSudo: jest.Mock };
  let service: AdminRolesService;

  let gateway: { disconnectUser: jest.Mock; refreshUserRooms: jest.Mock };

  beforeEach(() => {
    prisma = {
      roleProfile: {
        findFirst: jest.fn().mockResolvedValue(null),
        findUnique: jest.fn().mockResolvedValue({ id: 'p1', slug: 'mesero', name: 'Mesero', isSystem: false }),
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

  it('create: slug con tildes, nombre sin slug explícito', async () => {
    await service.create({ ...valid, name: 'Cajero Ñandú Mañana' } as any, sudo);
    expect(prisma.roleProfile.create.mock.calls[0][0].data.slug).toBe('cajero-nandu-manana');
  });

  it('create: slug explícito manda sobre el del nombre', async () => {
    await service.create({ ...valid, slug: 'mi-slug' } as any, sudo);
    expect(prisma.roleProfile.create.mock.calls[0][0].data.slug).toBe('mi-slug');
  });

  it('create: duplicado por nombre con otras mayúsculas (insensitive) y por slug -> 409', async () => {
    prisma.roleProfile.findFirst.mockResolvedValue({ id: 'x' });
    await expect(service.create({ ...valid, name: 'MESERO' } as any, sudo)).rejects.toBeInstanceOf(ConflictException);
    const where = prisma.roleProfile.findFirst.mock.calls[0][0].where;
    expect(where.OR[0]).toEqual({ name: { equals: 'MESERO', mode: 'insensitive' } });
    expect(where.OR[1]).toEqual({ slug: 'mesero' });
    expect(prisma.roleProfile.create).not.toHaveBeenCalled();
  });

  it('create: keys inventadas -> 400 con todas listadas, sin tocar la BD', async () => {
    const err = await service.create({ ...valid, permissions: ['pos.use', 'god.mode', 'x'] } as any, sudo).catch((e) => e);
    expect(err).toBeInstanceOf(BadRequestException);
    expect(err.message).toContain('god.mode, x');
    expect(prisma.roleProfile.findFirst).not.toHaveBeenCalled();
  });

  it('update: admin no recorta permisos ni vacíos; sistema no queda vacío; sin cuerpo útil 400', async () => {
    prisma.roleProfile.findUnique.mockResolvedValue({ id: 'p1', slug: 'admin', name: 'Administrador', isSystem: true });
    await expect(service.update('p1', { permissions: [] }, sudo)).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.update('p1', { name: 'Jefe' }, sudo)).resolves.toBeDefined();
    prisma.roleProfile.findUnique.mockResolvedValue({ id: 'p1', slug: 'cocina', name: 'Cocina', isSystem: true });
    await expect(service.update('p1', { permissions: [] }, sudo)).rejects.toThrow('al menos un permiso');
  });

  it('update: perfil custom sí puede quedar sin permisos; mismo nombre no dispara chequeo de unicidad', async () => {
    await service.update('p1', { permissions: [] }, sudo);
    expect(prisma.roleProfile.update.mock.calls[0][0].data.permissions).toEqual([]);
    await service.update('p1', { name: 'Mesero' }, sudo);
    expect(prisma.roleProfile.findFirst).not.toHaveBeenCalled();
  });

  it('update: renombrar a un nombre ajeno excluye el propio id; P2002 -> 409', async () => {
    prisma.roleProfile.findFirst.mockResolvedValue({ id: 'otro' });
    await expect(service.update('p1', { name: 'Otro' }, sudo)).rejects.toBeInstanceOf(ConflictException);
    expect(prisma.roleProfile.findFirst.mock.calls[0][0].where.id).toEqual({ not: 'p1' });
    prisma.roleProfile.findFirst.mockResolvedValue(null);
    prisma.roleProfile.update.mockRejectedValue(p('P2002'));
    await expect(service.update('p1', { name: 'Otro' }, sudo)).rejects.toBeInstanceOf(ConflictException);
  });

  it('update: keys inventadas -> 400', async () => {
    await expect(service.update('p1', { permissions: ['nope'] }, sudo)).rejects.toThrow('nope');
  });

  it('remove: P2003 -> 409; otro error se propaga; ok -> {ok:true}', async () => {
    prisma.roleProfile.delete.mockRejectedValueOnce(p('P2003'));
    await expect(service.remove('p1', sudo)).rejects.toBeInstanceOf(ConflictException);
    prisma.roleProfile.delete.mockRejectedValueOnce(new Error('boom'));
    await expect(service.remove('p1', sudo)).rejects.toThrow('boom');
    await expect(service.remove('p1', sudo)).resolves.toEqual({ ok: true });
  });

  it('remove: cuenta usuarios por roleProfileId del perfil', async () => {
    prisma.user.count.mockResolvedValue(1);
    await expect(service.remove('p1', sudo)).rejects.toThrow('tiene 1 usuarios');
    expect(prisma.user.count).toHaveBeenCalledWith({ where: { roleProfileId: 'p1' } });
  });

  it.each([
    ['create', (s: AdminRolesService) => s.create(valid as any, sudo2fa)],
    ['update', (s: AdminRolesService) => s.update('p1', { name: 'X' }, sudo2fa)],
    ['remove', (s: AdminRolesService) => s.remove('p1', sudo2fa)],
  ])('%s: sudo con 2FA fallido corta antes de tocar la BD', async (_n, run) => {
    twoFactor.assertSudo.mockRejectedValue(new ForbiddenException('sudo'));
    await expect(run(service)).rejects.toBeInstanceOf(ForbiddenException);
    expect(twoFactor.assertSudo).toHaveBeenCalledWith(sudo2fa);
    for (const fn of Object.values(prisma.roleProfile) as jest.Mock[]) expect(fn).not.toHaveBeenCalled();
    expect(prisma.user.count).not.toHaveBeenCalled();
  });

  it('sin 2FA no se exige sudo', async () => {
    await service.remove('p1', sudo);
    expect(twoFactor.assertSudo).not.toHaveBeenCalled();
  });
});
