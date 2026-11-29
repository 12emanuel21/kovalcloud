import { Body, Controller, Headers, HttpCode, HttpStatus, NotFoundException, Optional, Post, UnauthorizedException } from '@nestjs/common';
import { SystemHealthService } from '../health/system-health.service';
import { SessionStatusDto } from './dto/session-status.dto';
import { PrismaService } from '../prisma/prisma.service';
import { isValidInternalApiKey } from '../config/secrets';
import { syncWhatsAppBotNumber } from '../restaurants/whatsapp-bot-number';
import { SessionNumberDto } from './dto/session-number.dto';

/**
 * Canal interno microservicio Baileys -> backend (no lo usa el navegador).
 * Al abrir la sesión, Baileys informa el número real de la SIM vinculada; al desvincularse, null.
 * Solo con la clave interna x-api-key.
 */
@Controller('internal/whatsapp')
export class WhatsappSessionSyncController {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly health?: SystemHealthService,
  ) {}

  @Post('session')
  @HttpCode(HttpStatus.OK)
  async syncSession(@Headers('x-api-key') apiKey: string | undefined, @Body() dto: SessionNumberDto) {
    if (!isValidInternalApiKey(apiKey)) throw new UnauthorizedException('Clave interna inválida');
    const updated = await syncWhatsAppBotNumber(this.prisma, dto.restaurantId, dto.phoneNumber ?? null);
    return { success: true, updated };
  }

  /**
   * Estado de la sesión de Baileys (Radar de Catástrofes del SuperAdmin): una caída queda como alerta
   * del restaurante y al reconectar se resuelven sus alertas abiertas.
   */
  @Post('status')
  @HttpCode(HttpStatus.OK)
  async sessionStatus(@Headers('x-api-key') apiKey: string | undefined, @Body() dto: SessionStatusDto) {
    if (!isValidInternalApiKey(apiKey)) throw new UnauthorizedException('Clave interna inválida');
    const restaurant = await this.prisma.restaurant.findUnique({ where: { id: dto.restaurantId }, select: { id: true } });
    if (!restaurant) throw new NotFoundException('Restaurante no encontrado');
    const result = (await this.health?.baileysStatus(restaurant.id, dto)) ?? {};
    return { success: true, ...result };
  }
}
