import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { CreateMenuItemDto } from './dto/create-menu-item.dto';
import { UpdateMenuItemDto } from './dto/update-menu-item.dto';
import { ToggleAvailabilityDto } from './dto/toggle-availability.dto';
import { PrismaService } from '../prisma/prisma.service';
import { assertTenantAccess, TenantUser } from '../auth/tenant-access';
import { assertCompareAtPrice } from './menu-item-offer';
import { UpdateStockDto } from './dto/update-stock.dto';
import { publicStockView } from './stock-view';
import { assertUploadedImage, deleteMenuImage, writeMenuImage, type UploadedImageFile } from './menu-item-image';

@Injectable()
export class MenuItemsService {
  private readonly logger = new Logger(MenuItemsService.name);

  constructor(private prisma: PrismaService) { }

  /**
   * Foto del plato: valida el tipo real (JPEG/PNG/WebP) y el tamaño, la guarda en
   * uploads/menu/<uuid>.<ext> y deja en imageUrl la ruta pública. Borra la foto local anterior.
   */
  async uploadImage(restaurantId: string, itemId: string, file: UploadedImageFile) {
    const extension = assertUploadedImage(file);

    // El plato debe ser de este restaurante (TenantGuard ya validó el acceso a :id)
    const item = await this.prisma.menuItem.findFirst({
      where: { id: itemId, restaurantId, deletedAt: null },
      select: { id: true, imageUrl: true },
    });
    if (!item) throw new NotFoundException('Plato no encontrado');

    const imageUrl = await writeMenuImage(file!.buffer, extension);
    const updated = await this.prisma.menuItem.update({
      where: { id: itemId },
      data: { imageUrl },
    });

    await deleteMenuImage(item.imageUrl, this.logger);
    return updated;
  }

  /** Verifica que la categoría exista y pertenezca al restaurante indicado */
  private async assertCategoryBelongsTo(categoryId: string, restaurantId: string) {
    const category = await this.prisma.menuCategory.findFirst({ where: { id: categoryId, deletedAt: null } });
    if (!category) throw new NotFoundException('Categoría no encontrada');
    if (category.restaurantId !== restaurantId) {
      throw new BadRequestException('La categoría no pertenece a este restaurante');
    }
  }

  async create(createMenuItemDto: CreateMenuItemDto, user: TenantUser) {
    const {
      name,
      description,
      price,
      compareAtPrice,
      isRecommended,
      trackStock,
      stockQuantity,
      lowStockThreshold,
      imageUrl,
      isAvailable,
      restaurantId,
      categoryId,
    } = createMenuItemDto;
    assertTenantAccess(user, restaurantId);
    assertCompareAtPrice(price, compareAtPrice);
    await this.assertCategoryBelongsTo(categoryId, restaurantId);

    return await this.prisma.menuItem.create({
      data: {
        name,
        description,
        price,
        compareAtPrice: compareAtPrice ?? null,
        isRecommended: isRecommended ?? false,
        // Stock diario: activado sin cantidad = 0 (agotado hasta que se cargue el conteo)
        trackStock: trackStock ?? false,
        stockQuantity: trackStock ? (stockQuantity ?? 0) : (stockQuantity ?? null),
        ...(lowStockThreshold !== undefined ? { lowStockThreshold } : {}),
        imageUrl: imageUrl?.trim() || null,
        isAvailable: isAvailable ?? true,
        restaurantId,
        categoryId,
      },
    });
  }

  /**
   * Público (menú del cliente): exige filtrar por restaurantId o slug. recommended: solo los
   * productos marcados para que el asistente los sugiera (filtro rápido de Gestión de Menú).
   */
  async findAll(filter: { restaurantId?: string; slug?: string; recommended?: boolean }) {
    if (!filter.restaurantId && !filter.slug) {
      throw new BadRequestException('Debes indicar restaurantId o slug');
    }
    const items = await this.prisma.menuItem.findMany({
      where: {
        deletedAt: null,
        ...(filter.restaurantId && { restaurantId: filter.restaurantId }),
        ...(filter.slug && { restaurant: { slug: filter.slug } }),
        ...(filter.recommended && { isRecommended: true }),
      },
      include: { category: true },
    });
    // Carta pública: un producto sin unidades hoy se ve agotado y el carrito no pasa de las que quedan
    return items.map(publicStockView);
  }

  async findOne(id: string) {
    const item = await this.prisma.menuItem.findFirst({ where: { id, deletedAt: null } });
    if (!item) throw new NotFoundException('Plato no encontrado');
    return item;
  }

  async update(id: string, updateMenuItemDto: UpdateMenuItemDto, user: TenantUser) {
    const item = await this.findOne(id);
    assertTenantAccess(user, item.restaurantId);

    const { restaurantId, ...data } = updateMenuItemDto;
    if (restaurantId && restaurantId !== item.restaurantId) {
      throw new BadRequestException('No se puede mover un plato a otro restaurante');
    }
    if (data.categoryId && data.categoryId !== item.categoryId) {
      await this.assertCategoryBelongsTo(data.categoryId, item.restaurantId);
    }

    // Oferta: el precio anterior se valida contra el precio que queda (el nuevo o el actual).
    // Si sube el precio por encima de una oferta guardada sin tocarla, también se rechaza.
    const nextPrice = data.price ?? item.price;
    const nextCompareAt = data.compareAtPrice === undefined ? item.compareAtPrice : data.compareAtPrice;
    if (data.price !== undefined || data.compareAtPrice !== undefined) assertCompareAtPrice(nextPrice, nextCompareAt);

    // Stock diario: al activar el control sin cantidad, arranca en 0
    const tracking = data.trackStock ?? item.trackStock;
    const nextStock = data.stockQuantity === undefined ? item.stockQuantity : data.stockQuantity;
    if (tracking && (nextStock === null || nextStock === undefined)) data.stockQuantity = 0;

    // Enlace externo: "" o null quita la foto
    const imageUrl = data.imageUrl === undefined ? undefined : data.imageUrl?.trim() || null;
    const updated = await this.prisma.menuItem.update({
      where: { id },
      data: { ...data, imageUrl },
    });
    // Si se reemplazó o quitó una foto subida aquí, se borra el archivo
    if (imageUrl !== undefined && imageUrl !== item.imageUrl) await deleteMenuImage(item.imageUrl, this.logger);
    return updated;
  }

  /**
   * Ajuste rápido del stock del día (dueño o cocina, PATCH /menu-items/:id/stock): activar/desactivar
   * el control, fijar la cantidad (conteo de la mañana), el aviso de pocas unidades o sumar/restar
   * (delta). El delta es atómico y nunca deja el stock en negativo.
   */
  async updateStock(id: string, dto: UpdateStockDto, user: TenantUser) {
    const item = await this.findOne(id);
    assertTenantAccess(user, item.restaurantId);
    if (dto.delta !== undefined && dto.stockQuantity !== undefined) {
      throw new BadRequestException('Envía la cantidad exacta o el ajuste (+/-), no los dos');
    }
    const tracking = dto.trackStock ?? item.trackStock;
    if (dto.delta !== undefined && dto.delta !== 0 && !tracking) {
      throw new BadRequestException('Activa "Controlar unidades disponibles hoy" para ajustar la cantidad');
    }

    const data: { trackStock?: boolean; stockQuantity?: number | null; lowStockThreshold?: number } = {};
    if (dto.trackStock !== undefined) data.trackStock = dto.trackStock;
    if (dto.lowStockThreshold !== undefined) data.lowStockThreshold = dto.lowStockThreshold;
    if (dto.stockQuantity !== undefined) data.stockQuantity = dto.stockQuantity;
    const nextStock = dto.stockQuantity === undefined ? item.stockQuantity : dto.stockQuantity;
    if (tracking && (nextStock === null || nextStock === undefined)) data.stockQuantity = 0;
    if (Object.keys(data).length > 0) await this.prisma.menuItem.update({ where: { id }, data });

    if (dto.delta && dto.delta > 0) {
      await this.prisma.menuItem.updateMany({ where: { id }, data: { stockQuantity: { increment: dto.delta } } });
    } else if (dto.delta && dto.delta < 0) {
      const units = -dto.delta;
      const { count } = await this.prisma.menuItem.updateMany({
        where: { id, stockQuantity: { gte: units } },
        data: { stockQuantity: { decrement: units } },
      });
      // Restar más de lo que hay deja 0, nunca negativo
      if (count === 0) await this.prisma.menuItem.updateMany({ where: { id }, data: { stockQuantity: 0 } });
    }
    return this.prisma.menuItem.findUnique({ where: { id } });
  }

  /** Marca el plato disponible/agotado sin tocar el resto de campos */
  async toggleAvailability(id: string, dto: ToggleAvailabilityDto, user: TenantUser) {
    const item = await this.findOne(id);
    assertTenantAccess(user, item.restaurantId);
    return await this.prisma.menuItem.update({
      where: { id },
      data: { isAvailable: dto.isAvailable ?? !item.isAvailable },
    });
  }

  /**
   * Borrado lógico: el plato se oculta pero se conserva, porque los pedidos
   * históricos lo referencian (FK RESTRICT) y el historial financiero debe seguir intacto.
   */
  async remove(id: string, user: TenantUser) {
    const item = await this.findOne(id);
    assertTenantAccess(user, item.restaurantId);
    return await this.prisma.menuItem.update({
      where: { id },
      data: { deletedAt: new Date(), isAvailable: false },
    });
  }
}
