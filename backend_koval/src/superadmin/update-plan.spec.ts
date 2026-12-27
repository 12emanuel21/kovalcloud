import { SuperadminService } from './superadmin.service';

describe('SuperadminService.updatePlan: recalcula las salas de los sockets', () => {
  const row = { id: 'r1', planTier: 'PLUS', enabledFeatures: null };
  const build = () => {
    const prisma = {
      restaurant: {
        findUnique: jest.fn().mockResolvedValue(row),
        update: jest.fn().mockResolvedValue({ ...row, planTier: 'PRO' }),
      },
      menuItem: { updateMany: jest.fn().mockResolvedValue({ count: 0 }) },
    };
    const gateway = { refreshRestaurantRooms: jest.fn(), disconnectUser: jest.fn() };
    return { prisma, gateway, service: new SuperadminService(prisma as never, gateway as never) };
  };

  it('tras guardar recalcula salas del local (sin desconectar)', async () => {
    const { service, gateway, prisma } = build();
    await service.updatePlan('r1', { planTier: 'PRO' } as never);
    expect(prisma.restaurant.update).toHaveBeenCalled();
    expect(gateway.refreshRestaurantRooms).toHaveBeenCalledWith('r1');
    expect(gateway.disconnectUser).not.toHaveBeenCalled();
  });

  it('si el local no existe no desconecta a nadie', async () => {
    const { service, gateway, prisma } = build();
    prisma.restaurant.findUnique.mockResolvedValue(null);
    await expect(service.updatePlan('x', {} as never)).rejects.toThrow();
    expect(gateway.refreshRestaurantRooms).not.toHaveBeenCalled();
  });
});
