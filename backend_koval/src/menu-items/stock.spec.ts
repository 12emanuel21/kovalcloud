import { BadRequestException, ConflictException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { Role } from '@prisma/client';
import { OrdersService } from '../orders/orders.service';
import { MenuItemsService } from './menu-items.service';
import { MenuItemsController } from './menu-items.controller';
import { UpdateStockDto } from './dto/update-stock.dto';
import { PERMISSIONS_KEY } from '../permissions/permissions.decorator';
import { isLowStock, isSoldOutToday, releaseStock, reserveStock, stockAlertsOf } from './stock';
import { publicStockView } from './stock-view';

type Item = {
  id: string;
  restaurantId: string;
  name: string;
  price: number;
  isAvailable: boolean;
  trackStock: boolean;
  stockQuantity: number | null;
  lowStockThreshold: number;
};

const ITEMS: Item[] = [
  { id: 'pollo', restaurantId: 'rest-1', name: 'Pollo asado', price: 30000, isAvailable: true, trackStock: true, stockQuantity: 5, lowStockThreshold: 3 },
  { id: 'almuerzo', restaurantId: 'rest-1', name: 'Almuerzo', price: 15000, isAvailable: true, trackStock: true, stockQuantity: 1, lowStockThreshold: 3 },
  { id: 'gaseosa', restaurantId: 'rest-1', name: 'Gaseosa', price: 5000, isAvailable: true, trackStock: false, stockQuantity: null, lowStockThreshold: 3 },
];

/** Base de datos en memoria con UPDATE ... WHERE stockQuantity >= n (como Postgres) */
function memoryDb(seed: Item[] = ITEMS) {
  const store = new Map(seed.map((item) => [item.id, { ...item }]));
  const matches = (item: Item, where: any = {}) =>
    (where.id === undefined || (typeof where.id === 'string' ? item.id === where.id : where.id.in.includes(item.id))) &&
    (where.restaurantId === undefined || item.restaurantId === where.restaurantId) &&
    (where.trackStock === undefined || item.trackStock === where.trackStock) &&
    (where.stockQuantity?.gte === undefined || (item.stockQuantity ?? -1) >= where.stockQuantity.gte);
  const apply = (item: Item, data: any) => {
    const change = data.stockQuantity;
    if (typeof change === 'number' || change === null) item.stockQuantity = change;
    else if (change?.increment !== undefined) item.stockQuantity = item.stockQuantity === null ? null : item.stockQuantity + change.increment;
    else if (change?.decrement !== undefined) item.stockQuantity = (item.stockQuantity ?? 0) - change.decrement;
    for (const key of ['trackStock', 'lowStockThreshold'] as const) if (data[key] !== undefined) (item as any)[key] = data[key];
  };
  const menuItem = {
    findMany: jest.fn(async ({ where }: any) => [...store.values()].filter((item) => matches(item, where)).map((item) => ({ ...item }))),
    findUnique: jest.fn(async ({ where }: any) => (store.has(where.id) ? { ...store.get(where.id)! } : null)),
    findFirst: jest.fn(async ({ where }: any) => (store.has(where.id) ? { ...store.get(where.id)!, deletedAt: null } : null)),
    updateMany: jest.fn(async ({ where, data }: any) => {
      const hits = [...store.values()].filter((item) => matches(item, where));
      hits.forEach((item) => apply(item, data));
      return { count: hits.length };
    }),
    update: jest.fn(async ({ where, data }: any) => {
      apply(store.get(where.id)!, data);
      return { ...store.get(where.id)! };
    }),
  };
  const orderItem = { updateMany: jest.fn().mockResolvedValue({ count: 1 }), findMany: jest.fn() };
  return { store, menuItem, orderItem, stock: (id: string) => store.get(id)!.stockQuantity };
}

describe('Stock diario por unidades', () => {
  describe('motor', () => {
    it('descuenta de forma atómica, sumando el mismo producto en varias líneas; lo ilimitado no se toca', async () => {
      const db = memoryDb();
      const { reservedIds, levels } = await reserveStock(db as any, 'rest-1', [
        { menuItemId: 'pollo', quantity: 2 },
        { menuItemId: 'gaseosa', quantity: 4 },
        { menuItemId: 'pollo', quantity: 1 },
      ]);
      expect(db.stock('pollo')).toBe(2);
      expect(db.stock('gaseosa')).toBeNull();
      expect([...reservedIds]).toEqual(['pollo']);
      expect(levels).toEqual([{ menuItemId: 'pollo', name: 'Pollo asado', stockQuantity: 2, lowStockThreshold: 3 }]);
      // UPDATE condicionado: nunca deja el stock negativo
      expect(db.menuItem.updateMany).toHaveBeenCalledWith({
        where: { id: 'pollo', trackStock: true, stockQuantity: { gte: 3 } },
        data: { stockQuantity: { decrement: 3 } },
      });
    });

    it('sin unidades suficientes: OUT_OF_STOCK con cada producto y lo que queda', async () => {
      const db = memoryDb();
      const error = await reserveStock(db as any, 'rest-1', [
        { menuItemId: 'pollo', quantity: 2 },
        { menuItemId: 'almuerzo', quantity: 2 },
      ]).catch((e) => e);
      expect(error).toBeInstanceOf(ConflictException);
      expect(error.getResponse()).toMatchObject({
        code: 'OUT_OF_STOCK',
        message: 'No hay unidades suficientes de Almuerzo (quedan 1). Ajusta la cantidad o elige otro producto.',
        items: [{ menuItemId: 'almuerzo', name: 'Almuerzo', requested: 2, available: 1 }],
      });
    });

    it('dos pedidos por la última unidad: solo uno la obtiene', async () => {
      const db = memoryDb();
      const results = await Promise.allSettled([
        reserveStock(db as any, 'rest-1', [{ menuItemId: 'almuerzo', quantity: 1 }]),
        reserveStock(db as any, 'rest-1', [{ menuItemId: 'almuerzo', quantity: 1 }]),
      ]);
      expect(results.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
      expect(db.stock('almuerzo')).toBe(0);
    });

    it('devolver: solo las líneas que descontaron y las marca como devueltas', async () => {
      const db = memoryDb();
      await releaseStock(db as any, 'o1', [
        { menuItemId: 'pollo', quantity: 2, stockReserved: true },
        { menuItemId: 'almuerzo', quantity: 1, stockReserved: false },
      ]);
      expect(db.stock('pollo')).toBe(7);
      expect(db.stock('almuerzo')).toBe(1);
      expect(db.orderItem.updateMany).toHaveBeenCalledWith({ where: { orderId: 'o1', stockReserved: true }, data: { stockReserved: false } });
      // Nada reservado: no toca nada
      await releaseStock(db as any, 'o1', [{ menuItemId: 'pollo', quantity: 2, stockReserved: false }]);
      expect(db.stock('pollo')).toBe(7);
    });

    it('alertas: agotado con 0, pocas unidades con stock <= umbral', () => {
      const levels = [
        { menuItemId: 'a', name: 'A', stockQuantity: 0, lowStockThreshold: 3 },
        { menuItemId: 'b', name: 'B', stockQuantity: 3, lowStockThreshold: 3 },
        { menuItemId: 'c', name: 'C', stockQuantity: 4, lowStockThreshold: 3 },
      ];
      expect(stockAlertsOf(levels).map((a) => [a.menuItemId, a.status])).toEqual([
        ['a', 'OUT_OF_STOCK'],
        ['b', 'LOW_STOCK'],
      ]);
      expect(isSoldOutToday({ trackStock: true, stockQuantity: 0 })).toBe(true);
      expect(isSoldOutToday({ trackStock: false, stockQuantity: 0 })).toBe(false);
      expect(isLowStock({ trackStock: true, stockQuantity: 2, lowStockThreshold: 3 })).toBe(true);
    });

    it('carta pública: sin unidades hoy se ve agotado; el stock solo sale si se controla', () => {
      expect(publicStockView({ ...ITEMS[0], stockQuantity: 0 })).toMatchObject({ isAvailable: false, soldOutToday: true, stockQuantity: 0 });
      expect(publicStockView(ITEMS[0])).toMatchObject({ isAvailable: true, soldOutToday: false, stockQuantity: 5 });
      expect(publicStockView(ITEMS[2])).toMatchObject({ isAvailable: true, soldOutToday: false, stockQuantity: null });
    });
  });

  describe('pedidos (OrdersService)', () => {
    const restaurant = { id: 'rest-1', name: 'Betania', isTemporarilyClosed: false, businessHours: null, extendedUntil: null, branches: [] };

    const build = (seed: Item[] = ITEMS) => {
      const db = memoryDb(seed);
      const created: any[] = [];
      const orders = new Map<string, any>();
      const tx = {
        menuItem: db.menuItem,
        orderItem: {
          updateMany: jest.fn(async ({ where, data }: any) => {
            const order = orders.get(where.orderId);
            let count = 0;
            for (const item of order?.items ?? []) {
              const okReserved = where.stockReserved === undefined || item.stockReserved === where.stockReserved;
              const okItem = !where.menuItemId || where.menuItemId.in.includes(item.menuItemId);
              if (okReserved && okItem) {
                Object.assign(item, data);
                count++;
              }
            }
            return { count };
          }),
          findMany: jest.fn(async ({ where }: any) => orders.get(where.orderId).items.map((item: any) => ({ ...item }))),
        },
        order: {
          create: jest.fn(async ({ data }: any) => {
            const order = { id: `o${created.length + 1}`, createdAt: new Date(), paymentReference: null, ...data, items: data.items.create };
            created.push(order);
            orders.set(order.id, order);
            return order;
          }),
          updateMany: jest.fn(async ({ where, data }: any) => {
            const order = orders.get(where.id);
            const ok =
              order &&
              (where.status?.not !== undefined ? order.status !== where.status.not : where.status === undefined || order.status === where.status);
            if (ok) Object.assign(order, data);
            return { count: ok ? 1 : 0 };
          }),
          delete: jest.fn(async ({ where }: any) => orders.get(where.id)),
        },
      };
      const prisma: any = {
        restaurant: { findUnique: jest.fn().mockResolvedValue(restaurant) },
        menuItem: {
          findMany: jest.fn(async ({ where }: any) =>
            [...db.store.values()].filter((item) => where.id.in.includes(item.id) && item.isAvailable).map((item) => ({ ...item })),
          ),
        },
        order: {
          count: jest.fn().mockResolvedValue(0),
          findUnique: jest.fn(async ({ where }: any) => {
            const order = orders.get(where.id);
            return order
              ? { ...order, items: order.items.map((item: any) => ({ ...item, menuItem: { ...db.store.get(item.menuItemId) } })) }
              : null;
          }),
          update: jest.fn(async ({ where, data }: any) => {
            Object.assign(orders.get(where.id), data);
            return { ...orders.get(where.id), restaurant: { id: 'rest-1' } };
          }),
          delete: jest.fn(),
        },
        // Como Postgres: si algo lanza dentro de la transacción, se revierte todo
        $transaction: jest.fn(async (fn: any) => {
          const items = new Map([...db.store].map(([id, item]) => [id, { ...item }]));
          const saved = new Map([...orders].map(([id, order]) => [id, { ...order, items: order.items.map((i: any) => ({ ...i })) }]));
          try {
            return await fn(tx);
          } catch (error) {
            db.store.clear();
            items.forEach((item, id) => db.store.set(id, item));
            orders.clear();
            saved.forEach((order, id) => orders.set(id, order));
            throw error;
          }
        }),
      };
      const gateway = { emitNewOrder: jest.fn(), emitOrderStatusUpdated: jest.fn(), emitStockAlerts: jest.fn() };
      const customers: any = { safeTouch: jest.fn().mockResolvedValue({ id: 'cust-1' }) };
      const service = new OrdersService(prisma, gateway as any, { sendTextMessage: jest.fn() } as any, {} as any, customers);
      jest.spyOn(service, 'notifyCustomer').mockResolvedValue(undefined);
      return { service, db, created, orders, prisma, tx, gateway };
    };
    const dto = (items: Array<[string, number]>) =>
      ({
        restaurantId: 'rest-1',
        orderType: 'TAKEAWAY',
        customerName: 'Ana',
        customerPhone: '300 111 2233',
        items: items.map(([menuItemId, quantity]) => ({ menuItemId, quantity })),
      }) as any;
    const owner = { role: Role.OWNER, restaurantId: 'rest-1', permissions: ['orders.cancel', 'orders.manage'] };

    it('crear: descuenta en la transacción, marca las líneas y avisa al panel si quedan pocas', async () => {
      const { service, db, created, gateway } = build();
      await service.create(dto([['pollo', 2], ['gaseosa', 1]]));
      expect(db.stock('pollo')).toBe(3);
      expect(created[0].items).toEqual([
        expect.objectContaining({ menuItemId: 'pollo', quantity: 2, stockReserved: true }),
        expect.not.objectContaining({ stockReserved: true }),
      ]);
      expect(gateway.emitStockAlerts).toHaveBeenCalledWith('rest-1', [
        { menuItemId: 'pollo', name: 'Pollo asado', stockQuantity: 3, lowStockThreshold: 3, status: 'LOW_STOCK' },
      ]);
    });

    it('crear la última unidad: alerta de agotado', async () => {
      const { service, db, gateway } = build();
      await service.create(dto([['almuerzo', 1]]));
      expect(db.stock('almuerzo')).toBe(0);
      expect(gateway.emitStockAlerts.mock.calls[0][1]).toEqual([expect.objectContaining({ menuItemId: 'almuerzo', status: 'OUT_OF_STOCK' })]);
    });

    it('sin stock suficiente: 409 OUT_OF_STOCK con el producto y lo que queda; no se crea nada', async () => {
      const { service, db, created, gateway } = build();
      const error = await service.create(dto([['almuerzo', 3]])).catch((e) => e);
      expect(error).toBeInstanceOf(ConflictException);
      expect(error.getResponse()).toMatchObject({ code: 'OUT_OF_STOCK', items: [{ menuItemId: 'almuerzo', requested: 3, available: 1 }] });
      expect(created).toHaveLength(0);
      expect(db.stock('almuerzo')).toBe(1);
      expect(gateway.emitNewOrder).not.toHaveBeenCalled();
    });

    it('carrera: si entre la lectura y la transacción se agotó, la transacción lo bloquea', async () => {
      const { service, db, prisma, created } = build();
      // La lectura previa ve 1 unidad, pero otro pedido se la lleva antes de la transacción
      prisma.menuItem.findMany.mockImplementationOnce(async () => [{ ...ITEMS[1] }]);
      db.store.get('almuerzo')!.stockQuantity = 0;
      const error = await service.create(dto([['almuerzo', 1]])).catch((e) => e);
      expect(error.getResponse()).toMatchObject({ code: 'OUT_OF_STOCK', items: [{ available: 0 }] });
      expect(created).toHaveLength(0);
    });

    it('cancelar devuelve las unidades una sola vez (doble clic incluido)', async () => {
      const { service, db } = build();
      const order = await service.create(dto([['pollo', 2]]));
      expect(db.stock('pollo')).toBe(3);
      await service.updateOrderStatus(order.id, 'CANCELLED', owner);
      expect(db.stock('pollo')).toBe(5);
      await service.updateOrderStatus(order.id, 'CANCELLED', owner);
      expect(db.stock('pollo')).toBe(5);
    });

    it('reactivar un cancelado vuelve a descontar; si ya no alcanza, 409 y sigue cancelado', async () => {
      const { service, db, orders } = build();
      const order = await service.create(dto([['pollo', 2]]));
      await service.updateOrderStatus(order.id, 'CANCELLED', owner);
      await service.updateOrderStatus(order.id, 'PENDING', owner);
      expect(db.stock('pollo')).toBe(3);
      expect(orders.get(order.id).items[0].stockReserved).toBe(true);

      await service.updateOrderStatus(order.id, 'CANCELLED', owner);
      db.store.get('pollo')!.stockQuantity = 1;
      const error = await service.updateOrderStatus(order.id, 'PENDING', owner).catch((e) => e);
      expect(error.getResponse()).toMatchObject({ code: 'OUT_OF_STOCK' });
      expect(orders.get(order.id).status).toBe('CANCELLED');
    });

    it('borrar un pedido activo libera sus unidades', async () => {
      const { service, db } = build();
      const order = await service.create(dto([['pollo', 2]]));
      await service.remove(order.id, owner);
      expect(db.stock('pollo')).toBe(5);
    });
  });

  describe('ajuste rápido (PATCH /menu-items/:id/stock)', () => {
    const build = (seed: Item[] = ITEMS) => {
      const db = memoryDb(seed);
      const service = new MenuItemsService({ menuItem: db.menuItem } as any);
      return { service, db };
    };
    const cook = { role: Role.KITCHEN, restaurantId: 'rest-1' };

    it('cantidad exacta, +1 y -1 (nunca negativo), y el aviso de pocas unidades', async () => {
      const { service, db } = build();
      await service.updateStock('pollo', { stockQuantity: 24 }, cook);
      expect(db.stock('pollo')).toBe(24);
      await service.updateStock('pollo', { delta: 1 }, cook);
      expect(db.stock('pollo')).toBe(25);
      await service.updateStock('almuerzo', { delta: -1 }, cook);
      expect(db.stock('almuerzo')).toBe(0);
      await service.updateStock('almuerzo', { delta: -5 }, cook);
      expect(db.stock('almuerzo')).toBe(0);
      const updated = await service.updateStock('pollo', { lowStockThreshold: 5 }, cook);
      expect(updated).toMatchObject({ lowStockThreshold: 5, stockQuantity: 25 });
    });

    it('activar el control sin cantidad arranca en 0; ajustar sin control o enviar ambos: 400', async () => {
      const { service, db } = build();
      await service.updateStock('gaseosa', { trackStock: true }, cook);
      expect(db.store.get('gaseosa')).toMatchObject({ trackStock: true, stockQuantity: 0 });
      const { service: other } = build();
      await expect(other.updateStock('gaseosa', { delta: 1 }, cook)).rejects.toBeInstanceOf(BadRequestException);
      await expect(other.updateStock('pollo', { delta: 1, stockQuantity: 3 }, cook)).rejects.toBeInstanceOf(BadRequestException);
    });

    it('otro restaurante: prohibido', async () => {
      const { service } = build();
      await expect(service.updateStock('pollo', { delta: 1 }, { role: Role.OWNER, restaurantId: 'rest-2' })).rejects.toThrow();
    });

    it('DTO: enteros no negativos y ajuste acotado', () => {
      const errors = (body: Record<string, unknown>) => validateSync(plainToInstance(UpdateStockDto, body)).map((e) => e.property);
      expect(errors({ trackStock: true, stockQuantity: 5, lowStockThreshold: 3, delta: -1 })).toEqual([]);
      expect(errors({ stockQuantity: -1 })).toEqual(['stockQuantity']);
      expect(errors({ stockQuantity: 2.5 })).toEqual(['stockQuantity']);
      expect(errors({ delta: 5000 })).toEqual(['delta']);
    });

    it('el ajuste rápido de stock exige inventory.manage (cocina lo tiene)', () => {
      expect(Reflect.getMetadata(PERMISSIONS_KEY, MenuItemsController.prototype.updateStock)).toEqual(['inventory.manage']);
    });
  });
});
