import { Role } from '@prisma/client';
import { OrdersGateway, branchKitchenRoom } from './orders.gateway';
import { branchRoom } from './socket-rooms';

const KITCHEN_PERMS = ['kds.view', 'orders.view', 'orders.manage', 'menu.view', 'inventory.manage'];
const CAJA_PERMS = ['pos.use', 'orders.view', 'orders.manage', 'menu.view'];

describe('OrdersGateway · KDS segmentado por sede', () => {
  const build = () => {
    const emitted: Array<{ room: string; event: string; payload: any }> = [];
    const gateway = new OrdersGateway({} as any, {} as any);
    gateway.server = {
      to: (room: string) => ({ emit: (event: string, payload: any) => emitted.push({ room, event, payload }) }),
      sockets: { sockets: new Map() },
    } as any;
    return { gateway, emitted };
  };
  const socket = (user: Record<string, unknown>) => {
    const rooms = new Set<string>(['socket-id']);
    return {
      id: 'socket-id',
      data: { user: { id: 'u1', ...user } },
      rooms,
      join: jest.fn((room: string) => rooms.add(room)),
      leave: jest.fn((room: string) => rooms.delete(room)),
      emit: jest.fn(),
      disconnect: jest.fn(),
    } as any;
  };

  it('la cocina de una sede entra a la sala de su sede; sin sede, a la de cocina general; el dueño, a la general', async () => {
    const { gateway } = build();
    const branchKitchen = socket({ role: Role.KITCHEN, restaurantId: 'rest-1', branchId: 'b-60', permissions: KITCHEN_PERMS });
    const kitchen = socket({ role: Role.KITCHEN, restaurantId: 'rest-1', branchId: null, permissions: KITCHEN_PERMS });
    const owner = socket({ role: Role.OWNER, restaurantId: 'rest-1', branchId: null, permissions: ['dashboard.view', 'orders.view'] });
    await expect(gateway.handleJoinRestaurant(branchKitchen, { restaurantId: 'rest-1' })).resolves.toMatchObject({
      room: 'restaurant_rest-1_kitchen_b-60',
    });
    await expect(gateway.handleJoinRestaurant(kitchen, { restaurantId: 'rest-1' })).resolves.toMatchObject({ room: 'restaurant_rest-1_kitchen' });
    await expect(gateway.handleJoinRestaurant(owner, { restaurantId: 'rest-1' })).resolves.toMatchObject({ room: 'restaurant_rest-1' });
  });

  it('un pedido con sede se emite a la sala general, a la cocina general y a la cocina de su sede (sin importes)', () => {
    const { gateway, emitted } = build();
    gateway.emitNewOrder('rest-1', { id: 'o1', branchId: 'b-60', total: 31000, items: [] });
    expect(emitted.map((e) => e.room)).toEqual([
      'restaurant_rest-1',
      'restaurant_rest-1_kitchen',
      branchRoom('rest-1', 'b-60'),
      branchKitchenRoom('rest-1', 'b-60'),
    ]);
    expect(emitted[0].payload.total).toBe(31000);
    expect(emitted[1].payload.total).toBeNull();
    expect(emitted[2].payload.total).toBe(31000);
    expect(emitted[3].payload.total).toBeNull();
  });

  it('un pedido sin sede no se emite a ninguna cocina de sede', () => {
    const { gateway, emitted } = build();
    gateway.emitOrderStatusUpdated('rest-1', { id: 'o1', branchId: null, total: 1000, items: [] });
    expect(emitted.every((e) => !/_kitchen_/.test(e.room))).toBe(true);
    expect(new Set(emitted.map((e) => e.event))).toEqual(new Set(['order_status_updated', 'order_updated']));
  });

  it('al cambiar la sede de una cocina, sus KDS abiertos pasan a la sala de la nueva sede', async () => {
    const { gateway } = build();
    const client = socket({ role: Role.KITCHEN, restaurantId: 'rest-1', branchId: null, permissions: KITCHEN_PERMS });
    (gateway.server.sockets.sockets as Map<string, any>).set(client.id, client);
    await gateway.handleJoinRestaurant(client, { restaurantId: 'rest-1' });
    gateway.moveUserToBranch('u1', 'b-30');
    expect(client.rooms.has('restaurant_rest-1_kitchen')).toBe(false);
    expect(client.rooms.has('restaurant_rest-1_kitchen_b-30')).toBe(true);
    expect(client.data.user.branchId).toBe('b-30');
  });

  it('Caja con sede entra a la sala con importes de su sede, no a la general ni a la de cocina', async () => {
    const { gateway } = build();
    const caja = socket({ role: Role.KITCHEN, restaurantId: 'rest-1', branchId: 'b-60', permissions: CAJA_PERMS });
    const out: any = await gateway.handleJoinRestaurant(caja, { restaurantId: 'rest-1' });
    expect(out.room).toBe(branchRoom('rest-1', 'b-60'));
    expect(caja.rooms.has('restaurant_rest-1')).toBe(false);
    expect(caja.rooms.has('restaurant_rest-1_kitchen_b-60')).toBe(false);
  });

  it('sin orders.view ni kds.view el join se rechaza (unauthorized) y no se une a ninguna sala', async () => {
    const { gateway } = build();
    const chatsOnly = socket({ role: Role.KITCHEN, restaurantId: 'rest-1', permissions: ['chats.view'] });
    await gateway.handleJoinRestaurant(chatsOnly, { restaurantId: 'rest-1' });
    expect(chatsOnly.emit).toHaveBeenCalledWith('unauthorized', expect.anything());
    expect(chatsOnly.disconnect).toHaveBeenCalled();
    expect(chatsOnly.join).not.toHaveBeenCalled();
  });

  it('chats, reservas y stock van a salas propias, solo con su permiso', async () => {
    const { gateway, emitted } = build();
    const cocina = socket({ role: Role.KITCHEN, restaurantId: 'rest-1', permissions: KITCHEN_PERMS });
    const owner = socket({ role: Role.OWNER, restaurantId: 'rest-1', permissions: ['dashboard.view', 'orders.view', 'chats.view', 'reservations.manage'] });
    await gateway.handleJoinRestaurant(cocina, { restaurantId: 'rest-1' });
    await gateway.handleJoinRestaurant(owner, { restaurantId: 'rest-1' });
    expect([...cocina.rooms].sort()).toEqual(['restaurant_rest-1_kitchen', 'restaurant_rest-1_stock', 'socket-id']);
    expect([...owner.rooms].sort()).toEqual(['restaurant_rest-1', 'restaurant_rest-1_chats', 'restaurant_rest-1_reservations', 'socket-id']);

    gateway.emitChatAttention('rest-1', { customerPhone: '573000000000', reason: 'x' });
    gateway.emitIncomingMessage({ restaurantId: 'rest-1' } as any);
    gateway.emitReservationUpdated('rest-1', { id: 'r1', status: 'PENDING' });
    gateway.emitStockAlerts('rest-1', [{ menuItemId: 'm', name: 'Pizza', stockQuantity: 0, lowStockThreshold: 2, status: 'OUT_OF_STOCK' }]);
    expect(emitted.map((e) => `${e.event}@${e.room}`)).toEqual([
      'chat_attention_required@restaurant_rest-1_chats',
      'whatsapp:incoming_message@restaurant_rest-1_chats',
      'reservation_updated@restaurant_rest-1_reservations',
      'product_out_of_stock@restaurant_rest-1_stock',
    ]);
  });

  it('un restaurante ajeno se rechaza aunque tenga permisos', async () => {
    const { gateway } = build();
    const owner = socket({ role: Role.OWNER, restaurantId: 'rest-1', permissions: ['orders.view', 'dashboard.view'] });
    await gateway.handleJoinRestaurant(owner, { restaurantId: 'rest-2' });
    expect(owner.emit).toHaveBeenCalledWith('unauthorized', expect.anything());
    expect(owner.join).not.toHaveBeenCalled();
  });
});
