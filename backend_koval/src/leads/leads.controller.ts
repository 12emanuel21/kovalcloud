import { Body, Controller, Get, HttpCode, Param, Patch, Post, Query, UseGuards, ValidationPipe } from '@nestjs/common';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { Role } from '@prisma/client';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { LeadsService } from './leads.service';
import { CreateLeadDto, ListLeadsQueryDto, UpdateLeadDto } from './dto/lead.dto';

const strict = new ValidationPipe({ whitelist: true, transform: true });

/** Máximo de solicitudes por IP en 10 minutos (anti-spam; un prospecto real envía una o dos) */
export const LEADS_RATE_LIMIT = { limit: Number(process.env.LEADS_RATE_LIMIT) || 5, ttl: 10 * 60_000 };

/** Formulario "Solicitar demostración" de la landing (kobepos.com) */
@Controller('public/leads')
export class PublicLeadsController {
  constructor(private readonly leads: LeadsService) {}

  @Post()
  @HttpCode(201)
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: LEADS_RATE_LIMIT })
  create(@Body(strict) dto: CreateLeadDto) {
    return this.leads.create(dto);
  }
}

/** Bandeja de interesados: exclusiva del SUPERADMIN */
@Controller('superadmin/leads')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.SUPERADMIN)
export class SuperadminLeadsController {
  constructor(private readonly leads: LeadsService) {}

  @Get()
  list(@Query(strict) query: ListLeadsQueryDto) {
    return this.leads.list(query);
  }

  @Patch(':id')
  update(@Param('id') id: string, @Body(strict) dto: UpdateLeadDto) {
    return this.leads.update(id, dto);
  }
}
