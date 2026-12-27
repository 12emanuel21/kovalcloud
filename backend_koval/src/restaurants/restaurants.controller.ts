import { RequirePermissions } from '../permissions/permissions.decorator';
import { assertMetaCredentialsAccess } from './meta-credentials-access';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { TenantGuard } from '../auth/guards/tenant.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { TenantParam } from '../auth/decorators/tenant-param.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../auth/strategies/jwt.strategy';
import { SUDO_HEADER } from '../auth/sudo';
import { UseGuards, Controller, Get, Post, Body, Patch, Param, Delete, Headers, UseInterceptors, UploadedFile, BadRequestException, HttpCode, HttpStatus } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Role } from '@prisma/client';
import { RestaurantsService } from './restaurants.service';
import { CreateRestaurantDto } from './dto/create-restaurant.dto';
import { UpdateRestaurantDto } from './dto/update-restaurant.dto';
import { UpdateRestaurantConfigDto } from './dto/update-restaurant-config.dto';
import { ExtendHoursDto } from './dto/extend-hours.dto';
import { SPREADSHEET_EXTENSIONS } from './menu-spreadsheet';
import { MAX_MENU_IMAGE_BYTES, type UploadedImageFile } from '../menu-items/menu-item-image';

/** Tamaño máximo del archivo de importación (PDF o Excel) */
const MAX_IMPORT_FILE_BYTES = 10 * 1024 * 1024;

@Controller('restaurants')
export class RestaurantsController {
  constructor(private readonly restaurantsService: RestaurantsService) { }

  // Solo el SUPERADMIN da de alta restaurantes
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.SUPERADMIN)
  @Post()
  create(@Body() createRestaurantDto: CreateRestaurantDto) {
    return this.restaurantsService.create(createRestaurantDto);
  }

  // Listado global de tenants (incluye correos de los dueños): solo SUPERADMIN
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.SUPERADMIN)
  @Get()
  findAll() {
    return this.restaurantsService.findAll();
  }

  // Público: estado de apertura de la carta (la carta lo consulta cada pocos segundos)
  @Get('slug/:slug/status')
  findStatusBySlug(@Param('slug') slug: string) {
    return this.restaurantsService.findStatusBySlug(slug);
  }

  // Público: menú digital para clientes
  @Get('slug/:slug')
  findBySlug(@Param('slug') slug: string) {
    return this.restaurantsService.findBySlug(slug);
  }

  @UseGuards(JwtAuthGuard, TenantGuard)
  @RequirePermissions('settings.edit')
  @TenantParam('id')
  @Get(':id')
  findOne(@Param('id') id: string) {
    return this.restaurantsService.findOne(id);
  }

  @UseGuards(JwtAuthGuard, TenantGuard)
  @RequirePermissions('whatsapp.manage')
  @TenantParam('id')
  @Get(':id/whatsapp-config')
  findWhatsappConfig(@Param('id') id: string) {
    return this.restaurantsService.findWhatsappConfig(id);
  }

  // Perfil del local: settings.edit. Cambiar las llaves de Wompi exige Sudo Mode (lo decide el servicio)
  @UseGuards(JwtAuthGuard, TenantGuard)
  @RequirePermissions('settings.edit')
  @TenantParam('id')
  @Patch(':id/config')
  updateConfig(
    @Param('id') id: string,
    @Body() dto: UpdateRestaurantConfigDto,
    @CurrentUser() user: AuthenticatedUser,
    @Headers(SUDO_HEADER) sudoToken?: string,
  ) {
    return this.restaurantsService.updateConfig(id, dto, { user, sudoToken });
  }

  // Configuración de Wompi (secretos enmascarados): settings.edit
  @UseGuards(JwtAuthGuard, TenantGuard)
  @RequirePermissions('settings.edit')
  @TenantParam('id')
  @Get(':id/payments-config')
  findPaymentsConfig(@Param('id') id: string) {
    return this.restaurantsService.findPaymentsConfig(id);
  }

  // Prórroga de horario (botones rápidos del Kanban): settings.edit
  @UseGuards(JwtAuthGuard, TenantGuard)
  @RequirePermissions('settings.edit')
  @TenantParam('id')
  @Post(':id/extend-hours')
  @HttpCode(HttpStatus.OK)
  extendHours(@Param('id') id: string, @Body() dto: ExtendHoursDto) {
    return this.restaurantsService.extendHours(id, dto.minutes);
  }

  // Identidad del local: settings.edit (las credenciales de Meta exigen además whatsapp.manage). Cambiar las credenciales de Meta exige Sudo Mode (lo decide el servicio)
  @UseGuards(JwtAuthGuard, TenantGuard)
  @RequirePermissions('settings.edit')
  @TenantParam('id')
  @Patch(':id')
  update(
    @Param('id') id: string,
    @Body() updateRestaurantDto: UpdateRestaurantDto,
    @CurrentUser() user: AuthenticatedUser,
    @Headers(SUDO_HEADER) sudoToken?: string,
  ) {
    assertMetaCredentialsAccess(user, updateRestaurantDto);
    return this.restaurantsService.update(id, updateRestaurantDto, { user, sudoToken });
  }

  // Portada del hero: multer corta en 5 MB (413); el tipo real se valida en el servicio
  @UseGuards(JwtAuthGuard, TenantGuard)
  @RequirePermissions('settings.edit')
  @TenantParam('id')
  @Post(':id/banner')
  @UseInterceptors(FileInterceptor('image', { limits: { fileSize: MAX_MENU_IMAGE_BYTES, files: 1 } }))
  uploadBanner(@Param('id') id: string, @UploadedFile() file: UploadedImageFile) {
    return this.restaurantsService.uploadBanner(id, file);
  }

  // Borra en cascada TODO el tenant (pedidos, clientes, chats, menú, usuarios): solo SUPERADMIN
  @UseGuards(JwtAuthGuard, RolesGuard, TenantGuard)
  @Roles(Role.SUPERADMIN)
  @TenantParam('id')
  @Delete(':id')
  remove(@Param('id') id: string) {
    return this.restaurantsService.remove(id);
  }

  /**
   * Importación de menú, según el archivo recibido en `file`:
   * - PDF: digitalización con IA (comportamiento original del modal de importación).
   * - XLSX / XLS / CSV: carga masiva por columnas, todo o nada (ver importMenuFromSpreadsheet).
   * Exige menu.edit.
   */
  @UseGuards(JwtAuthGuard, TenantGuard)
  @RequirePermissions('menu.edit')
  @TenantParam('id')
  @Post(':id/menu/import')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_IMPORT_FILE_BYTES } }))
  async importMenu(
    @Param('id') id: string,
    @UploadedFile() file: { buffer: Buffer; originalname?: string; mimetype?: string },
  ) {
    if (!file) throw new BadRequestException('Adjunta un archivo en el campo "file" (PDF, Excel o CSV)');
    const filename = (file.originalname ?? '').toLowerCase();

    if (filename.endsWith('.pdf') || file.mimetype === 'application/pdf') {
      return this.restaurantsService.importMenuFromPdf(id, file.buffer);
    }
    if (SPREADSHEET_EXTENSIONS.some((ext) => filename.endsWith(ext))) {
      return this.restaurantsService.importMenuFromSpreadsheet(id, file.buffer, filename);
    }
    throw new BadRequestException('Formato no soportado: sube un PDF, un Excel (.xlsx/.xls) o un CSV');
  }
}
