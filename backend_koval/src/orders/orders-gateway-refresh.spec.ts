import { Role } from '@prisma/client';
import { OrdersGateway } from './orders.gateway';

const CAJA = ['pos.use', 'orders.view', 'orders.manage', 'chats.view'];
const CAJA_SIN_CHATS = ['pos.use', 'orders.view', 'orders.manage'];

describe('OrdersGateway · refresco de salas sin cerrar sesión', () => {
  const dbUser = (over: Record<string, unknown> = {}) => ({
    id: 'u1',
    role: Role.OWNER,
    restaurantId: 'rest-1',
    branchId: null,
    isActive: true,
    passwordChangedAt: null,
    roleProfile: { slug: 'caja', permissions: CAJA },
    restaurant: { planTier: 'PRO', enabledFeatures: null },
    ...over,
  });
  const build = (row: unknown) => {
    const prisma = { user: { findUnique: jest.fn().mockResolvedValue(row) } };
    const gateway = new OrdersGateway({} as any, prisma as any);
    const rooms = new Set<string>(['sid', 'restaurant_rest-1', 'restaurant_rest-1_chats']);
    const client = {
      id: 'sid',
      data: { user: { id: 'u1', role: Role.OWNER, restaurantId: 'rest-1', branchId: null, permissions: CAJA } },
      rooms,
      join: jest.fn((r: string) => rooms.add(r)),
      leave: jest.fn((r: string) => rooms.delete(r)),
      emit: jest.fn(),
      disconnect: jest.fn(),
    } as any;
    gateway.server = { sockets: { sockets: new Map([['sid', client]]) } } as any;
    return { gateway, client, rooms };
  };

  it('el plan pierde chats.view: pierde la sala _chats, conserva pedidos y no se rechaza', async () => {
    const { gateway, client, rooms } = build(dbUser({ roleProfile: { slug: 'caja', permissions: CAJA_SIN_CHATS } }));
    await gateway.refreshRestaurantRooms('rest-1');
    expect(rooms.has('restaurant_rest-1_chats')).toBe(false);
    expect(rooms.has('restaurant_rest-1')).toBe(true);
    expect(client.emit).not.toHaveBeenCalled();
    expect(client.disconnect).not.toHaveBeenCalled();
    expect(client.data.user.permissions).not.toContain('chats.view');
  });

  it('refreshUserRooms solo toca a los usuarios indicados', async () => {
    const { gateway, client } = build(dbUser());
    await gateway.refreshUserRooms(['otro']);
    expect(client.leave).not.toHaveBeenCalled();
  });

  it('el perfil pierde orders.view y kds.view: se rechaza (cierra sesión)', async () => {
    const { gateway, client } = build(dbUser({ roleProfile: { slug: 'x', permissions: ['menu.view'] } }));
    await gateway.refreshUserRooms(['u1']);
    expect(client.emit).toHaveBeenCalledWith('unauthorized', expect.any(Object));
    expect(client.disconnect).toHaveBeenCalledWith(true);
  });

  it('usuario inactivo: se rechaza', async () => {
    const { gateway, client } = build(dbUser({ isActive: false }));
    await gateway.refreshRestaurantRooms('rest-1');
    expect(client.disconnect).toHaveBeenCalledWith(true);
  });

  it('error de BD al recargar: desconecta sin emitir unauthorized (falla cerrado)', async () => {
    const { gateway, client } = build(null);
    (gateway as any).prisma.user.findUnique.mockRejectedValue(new Error('db caída'));
    await gateway.refreshRestaurantRooms('rest-1');
    expect(client.disconnect).toHaveBeenCalledWith(true);
    expect(client.emit).not.toHaveBeenCalledWith('unauthorized', expect.anything());
  });

  it('disconnectUser sigue rechazando', () => {
    const { gateway, client } = build(dbUser());
    gateway.disconnectUser('u1');
    expect(client.emit).toHaveBeenCalledWith('unauthorized', expect.any(Object));
    expect(client.disconnect).toHaveBeenCalledWith(true);
  });
});
