/** Sockets de pedidos: salas según permisos efectivos (perfil ∩ plan) cargados de la BD simulada */
import { JwtService } from '@nestjs/jwt';
import { Role } from '@prisma/client';
import { OrdersGateway } from '../orders/orders.gateway';

const SECRET = 'secreto-ficticio-solo-para-pruebas-0123456789';
const jwt = new JwtService({ secret: SECRET });
const CAJA = ['pos.use', 'orders.view', 'orders.manage', 'menu.view'];
const COCINA = ['kds.view', 'orders.view', 'orders.manage', 'menu.view', 'inventory.manage'];

describe('OrdersGateway · permisos y salas', () => {
  let profile: { slug: string; permissions: string[] };
  let planTier = 'PRO';
  let enabledFeatures: unknown = null;
  let gateway: OrdersGateway;

  beforeEach(() => {
    profile = { slug: 'custom', permissions: CAJA };
    planTier = 'PRO';
    enabledFeatures = null;
    const prisma = {
      user: {
        findUnique: jest.fn(async () => ({
          id: 'user-1', role: Role.KITCHEN, restaurantId: 'rest-a', branchId: null, isActive: true, passwordChangedAt: null,
          roleProfile: profile, restaurant: { planTier, enabledFeatures },
        })),
      },
    };
    gateway = new OrdersGateway(jwt, prisma as any);
  });

  const connect = async () => {
    const rooms = new Set<string>();
    const client: any = {
      id: 's1', data: {}, rooms,
      handshake: { auth: { token: jwt.sign({ sub: 'user-1', email: 'x@ejemplo.test', role: Role.KITCHEN, restaurantId: 'rest-a' }) }, headers: {}, query: {} },
      join: jest.fn((r: string) => rooms.add(r)), leave: jest.fn(), emit: jest.fn(), disconnect: jest.fn(),
    };
    await gateway.handleConnection(client);
    return client;
  };
  const join = async (restaurantId = 'rest-a') => {
    const client = await connect();
    const result = await gateway.handleJoinRestaurant(client, { restaurantId });
    return { client, result, rooms: [...client.rooms] as string[] };
  };

  it('sin orders.view ni kds.view: unauthorized, desconexión y ninguna sala', async () => {
    profile.permissions = ['chats.view', 'menu.view'];
    const { client, rooms } = await join();
    expect(client.emit).toHaveBeenCalledWith('unauthorized', expect.any(Object));
    expect(client.disconnect).toHaveBeenCalledWith(true);
    expect(rooms).toEqual([]);
  });

  it('Cocina: sala de cocina (sin importes), nunca la general', async () => {
    profile.permissions = COCINA;
    const { rooms } = await join();
    expect(rooms).toContain('restaurant_rest-a_kitchen');
    expect(rooms).not.toContain('restaurant_rest-a');
  });

  it('Caja: sala general con importes, sin sala de cocina', async () => {
    const { rooms } = await join();
    expect(rooms).toContain('restaurant_rest-a');
    expect(rooms).not.toContain('restaurant_rest-a_kitchen');
  });

  it('chats.view añade la sala _chats; sin él no entra', async () => {
    expect((await join()).rooms).not.toContain('restaurant_rest-a_chats');
    profile.permissions = [...CAJA, 'chats.view'];
    expect((await join()).rooms).toContain('restaurant_rest-a_chats');
  });

  it('plan PLUS: reservations.manage no abre la sala _reservations; con override sí', async () => {
    planTier = 'PLUS';
    profile.permissions = [...CAJA, 'reservations.manage'];
    expect((await join()).rooms).not.toContain('restaurant_rest-a_reservations');
    enabledFeatures = { reservations: true };
    expect((await join()).rooms).toContain('restaurant_rest-a_reservations');
  });

  it('pedir la sala de otro restaurante: unauthorized y sin salas', async () => {
    const { client, rooms } = await join('rest-b');
    expect(client.emit).toHaveBeenCalledWith('unauthorized', expect.any(Object));
    expect(rooms).toEqual([]);
  });

  it('token ausente o firmado con otra clave: unauthorized', async () => {
    for (const token of [undefined, new JwtService({ secret: 'otra-clave' }).sign({ sub: 'user-1' })]) {
      const client: any = { id: 's', data: {}, rooms: new Set(), handshake: { auth: { token }, headers: {}, query: {} }, emit: jest.fn(), disconnect: jest.fn(), join: jest.fn() };
      await gateway.handleConnection(client);
      expect(client.emit).toHaveBeenCalledWith('unauthorized', expect.any(Object));
    }
  });

  it('emitChatAttention e emitIncomingMessage solo salen a la sala _chats', () => {
    const to = jest.fn(() => ({ emit: jest.fn() }));
    gateway.server = { to } as any;
    gateway.emitChatAttention('rest-a', { customerPhone: '573000000000', reason: 'x' });
    gateway.emitIncomingMessage({ restaurantId: 'rest-a' } as any);
    expect(to.mock.calls.map((c) => (c as unknown[])[0])).toEqual(['restaurant_rest-a_chats', 'restaurant_rest-a_chats']);
  });
});
