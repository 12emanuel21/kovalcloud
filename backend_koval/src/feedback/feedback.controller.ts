import { FeatureGuard, RequiresFeature } from '../plans/feature.guard';
import { Body, Controller, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import { Role } from '@prisma/client';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { TenantGuard } from '../auth/guards/tenant.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { TenantParam } from '../auth/decorators/tenant-param.decorator';
import { FeedbackService } from './feedback.service';
import { SubmitFeedbackDto } from './dto/feedback.dto';

/** Encuesta pública del cliente (enlace único que le llega por WhatsApp) */
@Controller('public/feedback')
export class PublicFeedbackController {
  constructor(private readonly feedback: FeedbackService) {}

  @Get(':token')
  get(@Param('token') token: string) {
    return this.feedback.get(token);
  }

  @Post(':token')
  @UseGuards(ThrottlerGuard)
  submit(@Param('token') token: string, @Body() dto: SubmitFeedbackDto) {
    return this.feedback.submit(token, dto);
  }
}

/** Satisfacción del local (Dashboard): promedio de estrellas y últimos comentarios */
@Controller('restaurants/:id/feedback')
@UseGuards(JwtAuthGuard, RolesGuard, TenantGuard, FeatureGuard)
@RequiresFeature('satisfactionSurvey')
@Roles(Role.OWNER, Role.SUPERADMIN)
@TenantParam('id')
export class FeedbackController {
  constructor(private readonly feedback: FeedbackService) {}

  @Get('summary')
  summary(@Param('id') restaurantId: string, @Query('days') days?: string) {
    return this.feedback.summary(restaurantId, days);
  }
}
