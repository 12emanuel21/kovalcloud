import 'reflect-metadata';
import { BadRequestException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreateOrderDto, MAX_ORDER_TOTAL_COP } from './dto/create-order.dto';
import { OrdersService } from './orders.service';

const dtoWith = (quantity: number) =>
  plainToInstance(CreateOrderDto, {
    restaurantId: 'r1',
    customerName: 'Cliente',
    customerPhone: '3000000000',
    items: [{ menuItemId: 'm1', quantity }],
  });

describe('Límites del pedido público', () => {
  it('rechaza quantity 100 y acepta 99', async () => {
    const bad = await validate(dtoWith(100), { whitelist: true });
    expect(JSON.stringify(bad)).toContain('máximo 99');
    expect(await validate(dtoWith(99))).toHaveLength(0);
  });

  it('rechaza más de 50 productos', async () => {
    const dto = dtoWith(1);
    dto.items = Array.from({ length: 51 }, () => ({ menuItemId: 'm1', quantity: 1 }));
    expect((await validate(dto)).length).toBeGreaterThan(0);
  });

  it('el total sobre el tope se rechaza con 400', async () => {
    const restaurant = { id: 'r1', name: 'R', branches: [] };
    const prisma: any = {
      restaurant: { findUnique: jest.fn().mockResolvedValue(restaurant), findFirst: jest.fn().mockResolvedValue(restaurant) },
      menuItem: { findMany: jest.fn().mockResolvedValue([{ id: 'm1', price: MAX_ORDER_TOTAL_COP, name: 'Caro', trackStock: false }]) },
    };
    const service = new OrdersService(prisma, {} as any, {} as any, {} as any, {} as any);
    await expect(service.create({ ...(dtoWith(2) as any), restaurantId: 'r1' })).rejects.toThrow(/supera el máximo permitido/);
  });
});
