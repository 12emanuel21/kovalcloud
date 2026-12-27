import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { Role } from '@prisma/client';
import { AdminUsersService } from './admin-users.service';
import { ListAdminUsersQuery } from './dto/list-admin-users.query';

describe('AdminUsersService.list y ListAdminUsersQuery', () => {
  let prisma: any;
  let service: AdminUsersService;
  const RID = '3f2b8c1e-6a4d-4e0b-9c1a-1b2c3d4e5f60';

  beforeEach(() => {
    prisma = {
      user: { findMany: jest.fn().mockResolvedValue([]), count: jest.fn().mockResolvedValue(0) },
      $transaction: jest.fn().mockImplementation(async (ops: any[]) => Promise.all(ops)),
    };
    service = new AdminUsersService(prisma, {} as any, {} as any);
  });

  it('search: OR insensible sobre name, email, restaurant.name y restaurant.slug', async () => {
    await service.list({ search: 'ana' });
    const { where } = prisma.user.findMany.mock.calls[0][0];
    const ci = { contains: 'ana', mode: 'insensitive' };
    expect(where.OR).toEqual([
      { name: ci },
      { email: ci },
      { restaurant: { is: { name: ci } } },
      { restaurant: { is: { slug: ci } } },
    ]);
    // el count usa el mismo where
    expect(prisma.user.count.mock.calls[0][0].where).toEqual(where);
  });

  it('sin search no hay OR; role y restaurantId llegan al where', async () => {
    await service.list({ role: Role.KITCHEN, restaurantId: RID });
    const { where } = prisma.user.findMany.mock.calls[0][0];
    expect(where).toEqual({ role: Role.KITCHEN, restaurantId: RID });
    expect(where).not.toHaveProperty('OR');
  });

  it('roleProfileId llega al where y al count, combinado con role', async () => {
    const PID = '7a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d';
    await service.list({ role: Role.KITCHEN, roleProfileId: PID });
    const { where } = prisma.user.findMany.mock.calls[0][0];
    expect(where).toEqual({ role: Role.KITCHEN, roleProfileId: PID });
    expect(prisma.user.count.mock.calls[0][0].where).toEqual(where);
  });

  it('DTO rechaza roleProfileId no UUID', async () => {
    const errs = await validate(plainToInstance(ListAdminUsersQuery, { roleProfileId: 'x' }));
    expect(errs.some((e) => e.property === 'roleProfileId')).toBe(true);
  });

  it('paginación: por defecto page 1 / limit 25; skip/take correctos', async () => {
    const res = await service.list({});
    let args = prisma.user.findMany.mock.calls[0][0];
    expect(args).toMatchObject({ skip: 0, take: 25 });
    expect(res).toMatchObject({ page: 1, limit: 25 });
    await service.list({ page: 3, limit: 100 });
    args = prisma.user.findMany.mock.calls[1][0];
    expect(args).toMatchObject({ skip: 200, take: 100 });
  });

  it('select explícito sin password/twoFactorSecret y sin include', async () => {
    await service.list({});
    const args = prisma.user.findMany.mock.calls[0][0];
    expect(args).not.toHaveProperty('include');
    expect(args.select).toBeDefined();
    for (const k of ['password', 'twoFactorSecret', 'passwordChangedAt']) expect(args.select).not.toHaveProperty(k);
    expect(JSON.stringify(args.select)).not.toMatch(/password|twoFactorSecret/i);
  });

  describe('DTO', () => {
    const check = (plain: object) => validate(plainToInstance(ListAdminUsersQuery, plain));

    it('limit=101 falla, limit=100 pasa, limit=0 falla', async () => {
      const over = await check({ limit: '101' });
      expect(over.some((e) => e.property === 'limit')).toBe(true);
      expect(await check({ limit: '100' })).toHaveLength(0);
      expect((await check({ limit: '0' })).some((e) => e.property === 'limit')).toBe(true);
    });

    it('sin limit queda indefinido en el DTO y el servicio aplica 25', async () => {
      const dto = plainToInstance(ListAdminUsersQuery, {});
      expect(await validate(dto)).toHaveLength(0);
      expect(dto.limit).toBeUndefined();
      expect((await service.list(dto)).limit).toBe(25);
    });

    it('rechaza restaurantId no UUID, role inválido, search > 100 y page < 1', async () => {
      const props = (await check({ restaurantId: 'x', role: 'ROOT', search: 'a'.repeat(101), page: '0' })).map((e) => e.property);
      expect(props).toEqual(expect.arrayContaining(['restaurantId', 'role', 'search', 'page']));
    });
  });
});
