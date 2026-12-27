import { RequirePermissions } from '../permissions/permissions.decorator';
import { Controller, Param, Post, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { TenantGuard } from '../auth/guards/tenant.guard';
import { TenantParam } from '../auth/decorators/tenant-param.decorator';
import { MenuItemsService } from './menu-items.service';
import { MAX_MENU_IMAGE_BYTES } from './menu-item-image';

/**
 * Rutas de platos anidadas en el restaurante (TenantGuard valida :id).
 * Solo el OWNER del local o el SUPERADMIN.
 */
@Controller('restaurants/:id/menu-items')
@UseGuards(JwtAuthGuard, TenantGuard)
@RequirePermissions('menu.edit')
@TenantParam('id')
export class RestaurantMenuItemsController {
  constructor(private readonly menuItemsService: MenuItemsService) {}

  // multer corta en 5 MB (413) sin cargar archivos mayores en memoria; el tipo real se valida en el servicio
  @Post(':itemId/image')
  @UseInterceptors(FileInterceptor('image', { limits: { fileSize: MAX_MENU_IMAGE_BYTES, files: 1 } }))
  uploadImage(
    @Param('id') restaurantId: string,
    @Param('itemId') itemId: string,
    @UploadedFile() file: { buffer: Buffer; size: number } | undefined,
  ) {
    return this.menuItemsService.uploadImage(restaurantId, itemId, file);
  }
}
