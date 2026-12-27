import { RequirePermissions } from '../permissions/permissions.decorator';
import { Body, Controller, Get, HttpCode, HttpStatus, Param, Patch, Post, Res, StreamableFile, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { TenantGuard } from '../auth/guards/tenant.guard';
import { TenantParam } from '../auth/decorators/tenant-param.decorator';
import { ChatsService } from './chats.service';
import { SendChatMessageDto, SetHandoverDto } from './dto/chat-actions.dto';

/**
 * Inbox de WhatsApp del restaurante. Solo el OWNER de este local (TenantGuard)
 * o el SUPERADMIN (incluido el Modo Dios); KITCHEN queda fuera.
 */
@Controller('restaurants/:id/chats')
@UseGuards(JwtAuthGuard, TenantGuard)
@RequirePermissions('chats.view')
@TenantParam('id')
export class ChatsController {
  constructor(private readonly chatsService: ChatsService) {}

  @Get()
  listConversations(@Param('id') restaurantId: string) {
    return this.chatsService.listConversations(restaurantId);
  }

  /**
   * Adjunto de un chat (foto, comprobante, nota de voz, PDF) o la carta en PDF ("menu.pdf").
   * Con sesión: los comprobantes no se publican por nginx. Va antes de ":phone" para no confundirse.
   */
  @Get('media/:file')
  async getMedia(
    @Param('id') restaurantId: string,
    @Param('file') file: string,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    const media = await this.chatsService.openMedia(restaurantId, file);
    res.set({
      'Content-Type': media.mime,
      'Content-Disposition': `inline; filename="${media.downloadName}"`,
      'Cache-Control': 'private, max-age=3600',
      'X-Content-Type-Options': 'nosniff',
    });
    return new StreamableFile(media.stream);
  }

  @Get(':phone')
  getConversation(@Param('id') restaurantId: string, @Param('phone') phone: string) {
    return this.chatsService.getConversation(restaurantId, phone);
  }

  /** Bot activo / pausado (handover humano) y canal de envío */
  @Get(':phone/status')
  getStatus(@Param('id') restaurantId: string, @Param('phone') phone: string) {
    return this.chatsService.getStatus(restaurantId, phone);
  }

  /** Mensaje manual al cliente desde el panel (pausa el bot de esa conversación) */
  @RequirePermissions('chats.view', 'chats.reply')
  @Post(':phone/messages')
  sendMessage(@Param('id') restaurantId: string, @Param('phone') phone: string, @Body() dto: SendChatMessageDto) {
    return this.chatsService.sendManualMessage(restaurantId, phone, dto.text);
  }

  /** Reinicia el contexto de la IA para este cliente (reemplaza al comando público "reset") */
  @RequirePermissions('chats.view', 'chats.reply')
  @Post(':phone/reset')
  @HttpCode(HttpStatus.OK)
  resetContext(@Param('id') restaurantId: string, @Param('phone') phone: string) {
    return this.chatsService.resetContext(restaurantId, phone);
  }

  @RequirePermissions('chats.view', 'chats.reply')
  @Patch(':phone/handover')
  @HttpCode(HttpStatus.OK)
  setHandover(@Param('id') restaurantId: string, @Param('phone') phone: string, @Body() dto: SetHandoverDto) {
    return this.chatsService.setBotPaused(restaurantId, phone, dto.botPaused);
  }
}
