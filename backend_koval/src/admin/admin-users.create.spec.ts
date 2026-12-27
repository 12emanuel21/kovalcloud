import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { AdminUsersService } from './admin-users.service';

describe('AdminUsersService.create', () => {
  const sudo = { user: { id: 'sa-1', isTwoFactorEnabled: false } } as any;
  const sudo2fa = { user: { id: 'sa-1', isTwoFactorEnabled: true } } as any;
  const dto = { name: 'Ana', email: 'a@x.co', password: 'Passw0rd!', role: 'KITCHEN', restaurantId: 'r-1', branchId: 'b-1' } as any;
  const ownerDto = { ...dto, role: 'OWNER', branchId: undefined };
  let prisma: any;
  let twoFactor: { assertSudo: jest.Mock };
  let service: AdminUsersService;

  beforeEach(() => {
    prisma = {
      restaurant: { findUnique: jest.fn().mockResolvedValue({ id: 'r-1' }) },
      user: {
        findUnique: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockImplementation(async ({ data }) => ({ id: 'u-1', name: data.name, email: data.email, role: data.role, isActive: data.isActive })),
      },
      branch: { findFirst: jest.fn().mockResolvedValue({ id: 'b-1' }) },
    };
    twoFactor = { assertSudo: jest.fn() };
    service = new AdminUsersService(prisma, {} as any, twoFactor as any);
  });

  describe('creación exitosa', () => {
    it('hashea con bcrypt: lo guardado no es la clave y compare es true', async () => {
      await service.create(dto, sudo);
      const { data } = prisma.user.create.mock.calls[0][0];
      expect(data.password).not.toBe(dto.password);
      expect(await bcrypt.compare(dto.password, data.password)).toBe(true);
      expect(await bcrypt.compare('otra-clave-1', data.password)).toBe(false);
    });

    it('KITCHEN: activo, restaurantId y branchId correctos', async () => {
      await service.create(dto, sudo);
      const { data } = prisma.user.create.mock.calls[0][0];
      expect(data).toMatchObject({ name: 'Ana', email: 'a@x.co', role: 'KITCHEN', isActive: true, restaurantId: 'r-1', branchId: 'b-1' });
    });

    it('OWNER sin sede: no envía branchId ni consulta sedes', async () => {
      await service.create(ownerDto, sudo);
      const { data } = prisma.user.create.mock.calls[0][0];
      expect(data).not.toHaveProperty('branchId');
      expect(data.restaurantId).toBe('r-1');
      expect(prisma.branch.findFirst).not.toHaveBeenCalled();
    });

    it('el restaurantId guardado sale del restaurante hallado, no del dto crudo', async () => {
      prisma.restaurant.findUnique.mockResolvedValue({ id: 'r-real' });
      prisma.branch.findFirst.mockResolvedValue({ id: 'b-1' });
      await service.create(dto, sudo);
      expect(prisma.user.create.mock.calls[0][0].data.restaurantId).toBe('r-real');
      expect(prisma.branch.findFirst.mock.calls[0][0].where.restaurantId).toBe('r-real');
    });
  });

  describe('email duplicado', () => {
    it('chequeo previo -> 409 sin crear', async () => {
      prisma.user.findUnique.mockResolvedValue({ id: 'x' });
      await expect(service.create(dto, sudo)).rejects.toBeInstanceOf(ConflictException);
      expect(prisma.user.findUnique.mock.calls[0][0].where).toEqual({ email: 'a@x.co' });
      expect(prisma.user.create).not.toHaveBeenCalled();
    });

    it('P2002 en el create (carrera) -> 409', async () => {
      prisma.user.create.mockRejectedValue(new Prisma.PrismaClientKnownRequestError('dup', { code: 'P2002', clientVersion: 'x' }));
      await expect(service.create(dto, sudo)).rejects.toBeInstanceOf(ConflictException);
    });

    it('otros errores de prisma se propagan tal cual', async () => {
      const boom = new Error('db caída');
      prisma.user.create.mockRejectedValue(boom);
      await expect(service.create(dto, sudo)).rejects.toBe(boom);
    });
  });

  describe('sede y restaurante', () => {
    it('busca la sede filtrando por restaurantId del restaurante e isActive', async () => {
      await service.create(dto, sudo);
      expect(prisma.branch.findFirst.mock.calls[0][0].where).toEqual({ id: 'b-1', restaurantId: 'r-1', isActive: true });
    });

    it('sede de otro restaurante o inactiva (no hallada) -> 400 sin crear', async () => {
      prisma.branch.findFirst.mockResolvedValue(null);
      await expect(service.create(dto, sudo)).rejects.toBeInstanceOf(BadRequestException);
      expect(prisma.user.create).not.toHaveBeenCalled();
    });

    it('OWNER con branchId -> 400 sin consultar sede ni crear', async () => {
      await expect(service.create({ ...dto, role: 'OWNER' }, sudo)).rejects.toBeInstanceOf(BadRequestException);
      expect(prisma.branch.findFirst).not.toHaveBeenCalled();
      expect(prisma.user.create).not.toHaveBeenCalled();
    });

    it('restaurante inexistente -> 404 sin crear', async () => {
      prisma.restaurant.findUnique.mockResolvedValue(null);
      await expect(service.create(dto, sudo)).rejects.toBeInstanceOf(NotFoundException);
      expect(prisma.user.create).not.toHaveBeenCalled();
    });
  });

  describe('sin fuga de datos sensibles', () => {
    it('select explícito sin password/twoFactorSecret y sin include', async () => {
      const res = await service.create(dto, sudo);
      const args = prisma.user.create.mock.calls[0][0];
      expect(args.select).toBeDefined();
      expect(args.include).toBeUndefined();
      expect(args.select.password).toBeUndefined();
      expect(args.select.twoFactorSecret).toBeUndefined();
      expect(JSON.stringify(args.select)).not.toMatch(/password|twoFactorSecret|token/i);
      expect(res).not.toHaveProperty('password');
      expect(res).not.toHaveProperty('twoFactorSecret');
    });
  });

  describe('sudo / 2FA', () => {
    it('sin 2FA no exige assertSudo', async () => {
      await service.create(dto, sudo);
      expect(twoFactor.assertSudo).not.toHaveBeenCalled();
    });

    it('con 2FA llama assertSudo antes de cualquier acceso a BD', async () => {
      await service.create(dto, sudo2fa);
      const sudoOrder = twoFactor.assertSudo.mock.invocationCallOrder[0];
      const dbCalls = [prisma.restaurant.findUnique, prisma.branch.findFirst, prisma.user.findUnique, prisma.user.create];
      for (const fn of dbCalls) expect(sudoOrder).toBeLessThan(fn.mock.invocationCallOrder[0]);
      expect(twoFactor.assertSudo).toHaveBeenCalledWith(sudo2fa);
    });

    it('si assertSudo lanza, no se toca la BD ni se crea nada', async () => {
      twoFactor.assertSudo.mockRejectedValue(new Error('sudo inválido'));
      await expect(service.create(dto, sudo2fa)).rejects.toThrow('sudo inválido');
      expect(prisma.restaurant.findUnique).not.toHaveBeenCalled();
      expect(prisma.branch.findFirst).not.toHaveBeenCalled();
      expect(prisma.user.findUnique).not.toHaveBeenCalled();
      expect(prisma.user.create).not.toHaveBeenCalled();
    });
  });
});
