import { FeatureGuard, RequiresFeature } from '../plans/feature.guard';
import { Body, Controller, Delete, Get, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { Role } from '@prisma/client';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { TenantGuard } from '../auth/guards/tenant.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { TenantParam } from '../auth/decorators/tenant-param.decorator';
import { PromotionsService } from './promotions.service';
import { CreatePromotionDto, UpdatePromotionDto } from './dto/promotion.dto';

/** Promociones "gancho" del bot (Ajustes > Promociones): OWNER o SUPERADMIN del local */
@Controller('restaurants/:id/promotions')
@UseGuards(JwtAuthGuard, RolesGuard, TenantGuard, FeatureGuard)
@RequiresFeature('promotions')
@Roles(Role.OWNER, Role.SUPERADMIN)
@TenantParam('id')
export class PromotionsController {
  constructor(private readonly promotions: PromotionsService) {}

  @Get()
  list(@Param('id') restaurantId: string) {
    return this.promotions.list(restaurantId);
  }

  /** Plantillas listas para usar (el dueño las edita antes de guardar) */
  @Get('templates')
  templates() {
    return this.promotions.templates();
  }

  @Post()
  create(@Param('id') restaurantId: string, @Body() dto: CreatePromotionDto) {
    return this.promotions.create(restaurantId, dto);
  }

  @Patch(':promotionId')
  update(@Param('id') restaurantId: string, @Param('promotionId') promotionId: string, @Body() dto: UpdatePromotionDto) {
    return this.promotions.update(restaurantId, promotionId, dto);
  }

  @Delete(':promotionId')
  remove(@Param('id') restaurantId: string, @Param('promotionId') promotionId: string) {
    return this.promotions.remove(restaurantId, promotionId);
  }
}
