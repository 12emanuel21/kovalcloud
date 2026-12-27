import { RequirePermissions } from '../permissions/permissions.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../auth/strategies/jwt.strategy';
import { UseGuards, Controller, Get, Post, Body, Patch, Param, Delete, Query } from '@nestjs/common';
import { MenuItemsService } from './menu-items.service';
import { CreateMenuItemDto } from './dto/create-menu-item.dto';
import { UpdateMenuItemDto } from './dto/update-menu-item.dto';
import { ToggleAvailabilityDto } from './dto/toggle-availability.dto';
import { UpdateStockDto } from './dto/update-stock.dto';

@Controller('menu-items')
export class MenuItemsController {
  constructor(private readonly menuItemsService: MenuItemsService) { }

  @UseGuards(JwtAuthGuard)
  @RequirePermissions('menu.edit')
  @Post()
  create(@CurrentUser() user: AuthenticatedUser, @Body() createMenuItemDto: CreateMenuItemDto) {
    return this.menuItemsService.create(createMenuItemDto, user);
  }

  // Público: menú del cliente (requiere ?restaurantId= o ?slug=)
  @Get()
  findAll(
    @Query('restaurantId') restaurantId?: string,
    @Query('slug') slug?: string,
    // ?recommended=true: solo los marcados para el asistente
    @Query('recommended') recommended?: string,
  ) {
    return this.menuItemsService.findAll({ restaurantId, slug, recommended: recommended === 'true' });
  }

  @Get(':id')
  findOne(@Param('id') id: string) {
    return this.menuItemsService.findOne(id);
  }

  // La cocina puede marcar platos agotados; el servicio limita a los de su restaurante
  @UseGuards(JwtAuthGuard)
  @RequirePermissions('menu.view')
  @Patch(':id/toggle-availability')
  toggleAvailability(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: ToggleAvailabilityDto,
  ) {
    return this.menuItemsService.toggleAvailability(id, dto, user);
  }

  // Stock del día en un toque (dueño o cocina): cantidad, +1/-1, aviso de pocas unidades
  @UseGuards(JwtAuthGuard)
  @RequirePermissions('inventory.manage')
  @Patch(':id/stock')
  updateStock(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string, @Body() dto: UpdateStockDto) {
    return this.menuItemsService.updateStock(id, dto, user);
  }

  @UseGuards(JwtAuthGuard)
  @RequirePermissions('menu.edit')
  @Patch(':id')
  update(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() updateMenuItemDto: UpdateMenuItemDto,
  ) {
    return this.menuItemsService.update(id, updateMenuItemDto, user);
  }

  @UseGuards(JwtAuthGuard)
  @RequirePermissions('menu.edit')
  @Delete(':id')
  remove(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.menuItemsService.remove(id, user);
  }
}
