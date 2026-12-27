import { Role } from '@prisma/client';
import { JwtService } from '@nestjs/jwt';
import { UsersService } from './users.service';
import { TwoFactorAuthService } from '../auth/two-factor-auth.service';
import { AdminService } from '../admin/admin.service';
import { SYSTEM_PROFILES } from '../permissions/system-profiles';

const idOf = (slug: string) => SYSTEM_PROFILES.find((p) => p.slug === slug)!.id;

describe('perfil del sistema en altas', () => {
  it('UsersService.createEmployee: KITCHEN con perfil cocina, nunca admin', async () => {
    const prisma: any = {
      user: { findUnique: jest.fn().mockResolvedValue(null), create: jest.fn().mockImplementation(({ data }) => ({ id: 'n', ...data })) },
      restaurant: { findUnique: jest.fn().mockResolvedValue({ id: 'r-a' }) },
    };
    const service = new UsersService(prisma, { disconnectUser: jest.fn() } as any, new TwoFactorAuthService(new JwtService({})), {} as any);
    await service.createEmployee({ id: 'o', role: Role.OWNER, restaurantId: 'r-a', permissions: ['team.manage'] } as any, { name: 'Coc', email: 'c@x.co', password: 'secreta123' } as any);
    const { data } = prisma.user.create.mock.calls[0][0];
    expect(data).toMatchObject({ role: Role.KITCHEN, roleProfileId: idOf('cocina'), restaurantId: 'r-a' });
  });

  it('AdminService.createRestaurant: dueño OWNER con perfil admin', async () => {
    const tx: any = {
      plan: { findUnique: jest.fn().mockResolvedValue({ id: 'pl', name: 'Pro' }), findFirst: jest.fn() },
      restaurant: { create: jest.fn().mockResolvedValue({ id: 'r-new', name: 'Local', slug: 'local' }) },
      user: { create: jest.fn().mockImplementation(async ({ data }) => ({ id: 'ow', name: data.name, email: data.email, role: data.role })) },
    };
    const prisma: any = { $transaction: jest.fn().mockImplementation(async (fn: any) => fn(tx)) };
    const service = new AdminService(prisma, {} as any, {} as any);
    await service.createRestaurant({ restaurantName: 'Local', slug: 'local', ownerName: 'Dueño', ownerEmail: 'd@x.co', ownerPassword: 'Passw0rd!' } as any);
    const { data } = tx.user.create.mock.calls[0][0];
    expect(data).toMatchObject({ role: Role.OWNER, roleProfileId: idOf('admin'), restaurantId: 'r-new' });
  });
});
