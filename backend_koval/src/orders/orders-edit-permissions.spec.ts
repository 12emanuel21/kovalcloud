import { Reflector } from '@nestjs/core';
import { PermissionsGuard } from '../permissions/permissions.guard';
import { PERMISSIONS_KEY } from '../permissions/permissions.decorator';
import { OrdersController } from './orders.controller';

const CAJA = ['pos.use', 'orders.view', 'orders.manage', 'menu.view'];
const COCINA = ['kds.view', 'orders.view', 'orders.manage', 'menu.view', 'inventory.manage'];
const ORDER = { id: 'o1', total: 50000, subtotal: 48000, items: [{ unitPrice: 1, subtotal: 1 }] };

function guardFor(handler: unknown, permissions: string[]) {
  const prisma = {
    user: {
      findUnique: jest.fn().mockResolvedValue({
        role: 'KITCHEN',
        roleProfile: { slug: 'x', permissions },
        restaurant: { planTier: 'PRO', enabledFeatures: null },
      }),
    },
  };
  const guard = new PermissionsGuard(new Reflector(), prisma as never);
  const ctx = {
    getHandler: () => handler,
    getClass: () => OrdersController,
    switchToHttp: () => ({ getRequest: () => ({ user: { id: 'u1', role: 'KITCHEN' } }) }),
  } as never;
  return () => guard.canActivate(ctx);
}

describe('PATCH /orders/:id y POST /orders/:id/confirm-payment: solo Caja (orders.manage + pos.use)', () => {
  const proto = OrdersController.prototype;
  it.each([
    ['update', proto.update],
    ['confirmPayment', proto.confirmPayment],
  ])('%s exige orders.manage y pos.use', (_n, handler) => {
    expect(Reflect.getMetadata(PERMISSIONS_KEY, handler)).toEqual(['orders.manage', 'pos.use']);
  });

  it.each([
    ['update', proto.update],
    ['confirmPayment', proto.confirmPayment],
  ])('%s: Cocina (sin pos.use) recibe 403 y Caja pasa', async (_n, handler) => {
    await expect(guardFor(handler, COCINA)()).rejects.toThrow(/pos\.use/);
    await expect(guardFor(handler, CAJA)()).resolves.toBe(true);
  });

  it('los retornos pasan por orderViewFor: sin canSeeAmounts no hay importes; Caja los ve', async () => {
    const service = {
      update: jest.fn().mockResolvedValue(ORDER),
      confirmManualPayment: jest.fn().mockResolvedValue(ORDER),
    };
    const controller = new OrdersController(service as never);
    const kitchen = { id: 'u', role: 'KITCHEN', permissions: COCINA } as never;
    const caja = { id: 'u', role: 'KITCHEN', permissions: CAJA } as never;
    expect(await controller.update(kitchen, 'o1', {} as never)).toMatchObject({ total: null, subtotal: null });
    expect(await controller.confirmPayment(kitchen, 'o1')).toMatchObject({ total: null });
    expect(await controller.update(caja, 'o1', {} as never)).toMatchObject({ total: 50000 });
    expect(await controller.confirmPayment(caja, 'o1')).toMatchObject({ total: 50000 });
  });
});
