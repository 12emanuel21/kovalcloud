import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, UseGuards, ValidationPipe } from '@nestjs/common';
import { Role } from '@prisma/client';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { SuperadminService } from './superadmin.service';
import { UpdatePlanDto } from './dto/update-plan.dto';

/** Centro de Mando: exclusivo del SUPERADMIN (todo el controlador) */
@Controller('superadmin')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.SUPERADMIN)
export class SuperadminController {
  constructor(private readonly superadmin: SuperadminService) {}

  /** Resumen global, Radar de Catástrofes y tabla maestra de restaurantes */
  @Get('command-center')
  commandCenter() {
    return this.superadmin.commandCenter();
  }

  /** Plan (PLUS / PRO / CUSTOM) y módulos de un restaurante */
  @Patch('restaurants/:id/plan')
  updatePlan(
    @Param('id', ParseUUIDPipe) restaurantId: string,
    @Body(new ValidationPipe({ whitelist: true, transform: true })) dto: UpdatePlanDto,
  ) {
    return this.superadmin.updatePlan(restaurantId, dto);
  }
}
