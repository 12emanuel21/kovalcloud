import { BadRequestException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { Role } from '@prisma/client';
import { MenuItemsService } from './menu-items.service';
import { CreateMenuItemDto } from './dto/create-menu-item.dto';
import { UpdateMenuItemDto } from './dto/update-menu-item.dto';
import { activeCompareAtPrice, assertCompareAtPrice, discountPercent } from './menu-item-offer';

const owner = { role: Role.OWNER, restaurantId: 'rest-1' };
const ITEM = { id: 'item-1', restaurantId: 'rest-1', categoryId: 'cat-1', price: 20000, compareAtPrice: null, imageUrl: null };

describe('Productos · precio anterior (oferta) y recomendados', () => {
  const build = (item: Record<string, unknown> = ITEM) => {
    const prisma: any = {
      menuCategory: { findFirst: jest.fn().mockResolvedValue({ id: 'cat-1', restaurantId: 'rest-1' }) },
      menuItem: {
        create: jest.fn().mockImplementation(({ data }) => Promise.resolve({ id: 'new', ...data })),
        update: jest.fn().mockImplementation(({ data }) => Promise.resolve({ ...item, ...data })),
        findFirst: jest.fn().mockResolvedValue(item),
        findMany: jest.fn().mockResolvedValue([]),
      },
    };
    return { prisma, service: new MenuItemsService(prisma) };
  };
  const createDto = (extra: Record<string, unknown> = {}) =>
    ({ name: 'Combo', price: 20000, restaurantId: 'rest-1', categoryId: 'cat-1', ...extra }) as CreateMenuItemDto;

  it('el precio anterior debe ser mayor que el precio actual; vacío quita la oferta', () => {
    expect(() => assertCompareAtPrice(20000, 25000)).not.toThrow();
    expect(() => assertCompareAtPrice(20000, null)).not.toThrow();
    expect(() => assertCompareAtPrice(20000, undefined)).not.toThrow();
    expect(() => assertCompareAtPrice(20000, 20000)).toThrow(BadRequestException);
    expect(() => assertCompareAtPrice(20000, 15000)).toThrow('El precio anterior debe ser mayor que el precio actual');
  });

  it('oferta vigente y % de ahorro solo con precio anterior mayor', () => {
    expect(activeCompareAtPrice({ price: 20000, compareAtPrice: 25000 })).toBe(25000);
    expect(discountPercent({ price: 20000, compareAtPrice: 25000 })).toBe(20);
    expect(activeCompareAtPrice({ price: 20000, compareAtPrice: 18000 })).toBeNull();
    expect(discountPercent({ price: 20000, compareAtPrice: null })).toBeNull();
  });

  it('crear: guarda precio anterior y recomendado; rechaza un precio anterior menor', async () => {
    const { service, prisma } = build();
    await service.create(createDto({ compareAtPrice: 25000, isRecommended: true }), owner);
    expect(prisma.menuItem.create.mock.calls[0][0].data).toMatchObject({ compareAtPrice: 25000, isRecommended: true });
    await service.create(createDto(), owner);
    expect(prisma.menuItem.create.mock.calls[1][0].data).toMatchObject({ compareAtPrice: null, isRecommended: false });
    await expect(service.create(createDto({ compareAtPrice: 19000 }), owner)).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.menuItem.create).toHaveBeenCalledTimes(2);
  });

  it('editar: valida contra el precio que queda (nuevo o actual) y permite quitar la oferta', async () => {
    const { service, prisma } = build({ ...ITEM, compareAtPrice: 25000 });
    await service.update('item-1', { compareAtPrice: 30000 } as UpdateMenuItemDto, owner);
    await service.update('item-1', { compareAtPrice: null } as UpdateMenuItemDto, owner);
    await service.update('item-1', { isRecommended: true } as UpdateMenuItemDto, owner);
    expect(prisma.menuItem.update.mock.calls.map(([call]: any) => call.data)).toEqual([
      expect.objectContaining({ compareAtPrice: 30000 }),
      expect.objectContaining({ compareAtPrice: null }),
      expect.objectContaining({ isRecommended: true }),
    ]);
    // Subir el precio por encima de la oferta guardada sin tocarla: rechazado
    await expect(service.update('item-1', { price: 26000 } as UpdateMenuItemDto, owner)).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.update('item-1', { price: 26000, compareAtPrice: 24000 } as UpdateMenuItemDto, owner)).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(prisma.menuItem.update).toHaveBeenCalledTimes(3);
  });

  it('filtro rápido: ?recommended=true trae solo los marcados', async () => {
    const { service, prisma } = build();
    await service.findAll({ restaurantId: 'rest-1', recommended: true });
    await service.findAll({ restaurantId: 'rest-1' });
    expect(prisma.menuItem.findMany.mock.calls[0][0].where).toMatchObject({ restaurantId: 'rest-1', isRecommended: true });
    expect(prisma.menuItem.findMany.mock.calls[1][0].where).not.toHaveProperty('isRecommended');
  });

  it('DTO: precio anterior numérico y no negativo (null permitido); recomendado booleano', () => {
    const errors = (body: Record<string, unknown>) =>
      validateSync(plainToInstance(UpdateMenuItemDto, body)).map((error) => error.property);
    expect(errors({ compareAtPrice: 25000, isRecommended: true })).toEqual([]);
    expect(errors({ compareAtPrice: null })).toEqual([]);
    expect(errors({ compareAtPrice: -1 })).toEqual(['compareAtPrice']);
    expect(errors({ compareAtPrice: 'mucho' })).toEqual(['compareAtPrice']);
    expect(errors({ isRecommended: 'sí' })).toEqual(['isRecommended']);
  });
});
