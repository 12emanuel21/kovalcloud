import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { CreateMenuItemDto } from './dto/create-menu-item.dto';
import { UpdateMenuItemDto } from './dto/update-menu-item.dto';
import { ToggleAvailabilityDto } from './dto/toggle-availability.dto';
import { PrismaService } from '../prisma/prisma.service';
import { assertTenantAccess, TenantUser } from '../auth/tenant-access';
import { assertCompareAtPrice } from './menu-item-offer';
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
    const { name, description, price, compareAtPrice, isRecommended, imageUrl, isAvailable, restaurantId, categoryId } =
      createMenuItemDto;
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
    return await this.prisma.menuItem.findMany({
      where: {
        deletedAt: null,
        ...(filter.restaurantId && { restaurantId: filter.restaurantId }),
        ...(filter.slug && { restaurant: { slug: filter.slug } }),
        ...(filter.recommended && { isRecommended: true }),
      },
      include: { category: true },
    });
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
