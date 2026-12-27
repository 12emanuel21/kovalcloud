import {
  WebSocketGateway,
  WebSocketServer,
  SubscribeMessage,
  OnGatewayConnection,
  OnGatewayDisconnect,
  MessageBody,
  ConnectedSocket,
} from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';
import { Logger } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Role } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import type { JwtPayload } from '../auth/strategies/jwt.strategy';
import { redactOrderFinancials } from './order-visibility';
import { isTokenRevoked } from '../auth/token-revocation';
import { corsOrigin } from '../common/cors-origins';
import { INCOMING_MESSAGE_EVENT, type IncomingMessageAlert } from '../chats/incoming-message-alert';
import { applyRooms, loadSocketUser, type SocketUser } from './socket-refresh';
import {
  branchKitchenRoom,
  branchRoom,
  canJoinOrders,
  chatsRoom,
  kitchenRoom,
  reservationsRoom,
  restaurantRoom,
  roomsFor,
  stockRoom,
} from './socket-rooms';

export { branchKitchenRoom };

// Mismos orígenes que la API REST (FRONTEND_URL, kobepos.com, www.kobepos.com...); la conexión exige JWT
@WebSocketGateway({
  cors: {
    origin: corsOrigin,
  },
})
export class OrdersGateway implements OnGatewayConnection, OnGatewayDisconnect {
  @WebSocketServer()
  server: Server;

  private readonly logger = new Logger(OrdersGateway.name);

  constructor(
    private readonly jwtService: JwtService,
    private readonly prisma: PrismaService,
  ) {}

  /** Token desde handshake.auth.token, header Authorization o query ?token= */
  private extractToken(client: Socket): string | null {
    const authToken = client.handshake.auth?.token;
    if (typeof authToken === 'string' && authToken) return authToken.replace(/^Bearer\s+/i, '');

    const header = client.handshake.headers?.authorization;
    if (typeof header === 'string' && /^Bearer\s+/i.test(header)) return header.replace(/^Bearer\s+/i, '');

    const queryToken = client.handshake.query?.token;
    if (typeof queryToken === 'string' && queryToken) return queryToken;

    return null;
  }

  /** Verifica el JWT y carga rol/restaurante actuales desde la BD */
  private async authenticate(client: Socket): Promise<SocketUser | null> {
    const token = this.extractToken(client);
    if (!token) return null;
    try {
      const payload = await this.jwtService.verifyAsync<JwtPayload>(token);
      const loaded = await loadSocketUser(this.prisma, payload.sub);
      if (!loaded || isTokenRevoked(payload.iat, loaded.passwordChangedAt)) return null;
      return loaded.user;
    } catch {
      return null;
    }
  }

  private reject(client: Socket, reason: string) {
    this.logger.warn(`⛔ WebSocket ${client.id} rechazado: ${reason}`);
    client.emit('unauthorized', { message: reason });
    client.disconnect(true);
  }

  async handleConnection(client: Socket) {
    const user = await this.authenticate(client);
    if (!user) {
      return this.reject(client, 'Token ausente o inválido');
    }
    client.data.user = user;
    this.logger.log(`🔌 Cliente WebSocket conectado: ${client.id} (${user.role})`);
  }

  handleDisconnect(client: Socket) {
    this.logger.log(`❌ Cliente WebSocket desconectado: ${client.id}`);
  }

  @SubscribeMessage('join_restaurant')
  async handleJoinRestaurant(
    @ConnectedSocket() client: Socket,
    @MessageBody() data: { restaurantId: string } | string,
  ) {
    // handleConnection es async: si el join llega antes de terminar, se autentica aquí
    const user: SocketUser | null = client.data.user ?? (await this.authenticate(client));
    if (!user) {
      return this.reject(client, 'Token ausente o inválido');
    }

    const restaurantId = typeof data === 'string' ? data : data?.restaurantId;
    if (!restaurantId) return;

    if (user.role !== Role.SUPERADMIN && user.restaurantId !== restaurantId) {
      return this.reject(client, `Sin acceso a la sala del restaurante ${restaurantId}`);
    }

    // Sin permiso para ver pedidos o la cocina no se entra a ninguna sala
    if (!canJoinOrders(user)) {
      return this.reject(client, 'Tu perfil no tiene permiso para recibir eventos en tiempo real');
    }

    // Las salas las decide el servidor por permisos: importes solo con canSeeAmounts; chats, reservas y stock aparte
    const rooms = roomsFor(user, restaurantId);
    for (const room of rooms) void client.join(room);
    this.logger.log(`🏢 Cliente ${client.id} suscrito a salas: ${rooms.join(', ')}`);
    return { event: 'joined_restaurant', room: rooms[0], rooms };
  }

  /**
   * La cuenta cambió de sede: sus pantallas abiertas pasan a las salas de la nueva sede sin recargar
   * ni cerrar sesión (las salas se recalculan con sus permisos).
   */
  moveUserToBranch(userId: string, branchId: string | null) {
    if (!this.server) return;
    for (const client of this.server.sockets.sockets.values()) {
      const user = client.data.user as SocketUser | undefined;
      if (user?.id === userId && user.restaurantId) applyRooms(client, { ...user, branchId });
    }
  }

  /** Cierra en el acto los WebSockets de un usuario (desactivación, cambio de contraseña o de rol base) */
  disconnectUser(userId: string, reason = 'Tu acceso al sistema fue desactivado') {
    if (!this.server) return;
    for (const client of this.server.sockets.sockets.values()) {
      if ((client.data.user as SocketUser | undefined)?.id === userId) {
        this.reject(client, reason);
      }
    }
  }

  /** Cambió el perfil o los permisos de estos usuarios: se recalculan sus salas sin cerrar la sesión */
  async refreshUserRooms(userIds: string[]) {
    const ids = new Set(userIds);
    await this.refreshWhere((user) => ids.has(user.id));
  }

  /** Cambió el plan del restaurante: se recalculan las salas de todos sus sockets sin cerrar la sesión */
  async refreshRestaurantRooms(restaurantId: string) {
    await this.refreshWhere((user) => user.restaurantId === restaurantId);
  }

  private async refreshWhere(match: (user: SocketUser) => boolean) {
    if (!this.server) return;
    for (const client of [...this.server.sockets.sockets.values()]) {
      const current = client.data.user as SocketUser | undefined;
      if (!current || !match(current)) continue;
      try {
        const updated = (await loadSocketUser(this.prisma, current.id))?.user;
        // Sin acceso (inactivo o sin orders.view/kds.view) cerrar la sesión es lo correcto
        if (!updated || !canJoinOrders(updated)) this.reject(client, 'Tu acceso a los pedidos en tiempo real cambió');
        else applyRooms(client, updated);
      } catch (error) {
        // Fallar cerrado: sin 'unauthorized' (no cierra la sesión), el cliente se reautentica al reconectar
        this.logger.warn(`No se pudieron recalcular las salas de ${client.id}: ${(error as Error).message}`);
        client.disconnect(true);
      }
    }
  }

  /**
   * Emite a la sala completa del restaurante y, sin importes, a la sala de cocina general. Si el
   * pedido tiene sede, también (sin importes) a la cocina de esa sede.
   */
  private emitToRestaurant(restaurantId: string, events: string[], order: unknown) {
    if (!this.server) return;
    const kitchenOrder = redactOrderFinancials(order as Record<string, any>);
    const branchId = (order as { branchId?: unknown } | null)?.branchId;
    for (const event of events) {
      this.server.to(restaurantRoom(restaurantId)).emit(event, order);
      this.server.to(kitchenRoom(restaurantId)).emit(event, kitchenOrder);
      if (typeof branchId === 'string' && branchId) {
        // Quien tiene sede solo recibe los pedidos de su sede: con importes (Caja) o sin ellos (cocina)
        this.server.to(branchRoom(restaurantId, branchId)).emit(event, order);
        this.server.to(branchKitchenRoom(restaurantId, branchId)).emit(event, kitchenOrder);
      }
    }
  }

  emitNewOrder(restaurantId: string, order: unknown) {
    this.logger.log(`🔔 Emitiendo evento [new_order] a sala restaurant_${restaurantId}`);
    this.emitToRestaurant(restaurantId, ['new_order'], order);
  }

  emitOrderUpdated(restaurantId: string, order: unknown) {
    this.logger.log(`🔄 Emitiendo evento [order_updated] a sala restaurant_${restaurantId}`);
    this.emitToRestaurant(restaurantId, ['order_updated'], order);
  }

  emitOrderStatusUpdated(restaurantId: string, order: unknown) {
    this.logger.log(`🔄 Emitiendo evento [order_status_updated] / [order_updated] a sala restaurant_${restaurantId}`);
    this.emitToRestaurant(restaurantId, ['order_status_updated', 'order_updated'], order);
  }

  /** Reserva nueva o con cambio de estado (bot o panel): la vista de Reservas se actualiza sola */
  emitReservationUpdated(restaurantId: string, reservation: { id: string; status: string }) {
    if (!this.server) return;
    this.server.to(reservationsRoom(restaurantId)).emit('reservation_updated', { restaurantId, ...reservation });
  }

  /**
   * Stock diario: un producto quedó con pocas unidades (product_low_stock) o agotado
   * (product_out_of_stock). Va a la sala de stock (inventory.manage o menu.view).
   */
  emitStockAlerts(
    restaurantId: string,
    alerts: Array<{ menuItemId: string; name: string; stockQuantity: number; lowStockThreshold: number; status: 'OUT_OF_STOCK' | 'LOW_STOCK' }>,
  ) {
    if (!this.server) return;
    for (const alert of alerts) {
      const event = alert.status === 'OUT_OF_STOCK' ? 'product_out_of_stock' : 'product_low_stock';
      this.logger.log(`📦 Emitiendo evento [${event}] (${alert.name}: ${alert.stockQuantity}) a sala restaurant_${restaurantId}`);
      this.server.to(stockRoom(restaurantId)).emit(event, { restaurantId, ...alert });
    }
  }

  /**
   * Chat que necesita a una persona (protocolo anti-tóxico o reclamo): la IA ya se pausó sola. Va solo
   * a la sala de chats (chats.view); la cocina no lo recibe.
   */
  emitChatAttention(restaurantId: string, alert: { customerPhone: string; reason: string }) {
    if (!this.server) return;
    this.logger.warn(`⚠️ Emitiendo evento [chat_attention_required] a sala restaurant_${restaurantId}`);
    this.server
      .to(chatsRoom(restaurantId))
      .emit('chat_attention_required', { restaurantId, ...alert, at: new Date().toISOString() });
  }

  /**
   * Un cliente escribió por WhatsApp: aviso para la caja / Inbox (badge, toast y sonido del panel).
   * Va solo a la sala de chats (chats.view); la cocina no lo recibe.
   */
  emitIncomingMessage(alert: IncomingMessageAlert) {
    if (!this.server) return;
    this.server.to(chatsRoom(alert.restaurantId)).emit(INCOMING_MESSAGE_EVENT, alert);
  }

  /**
   * El pedido pasó a otra sede (al definir el domicilio en el Kanban): la cocina de la sede anterior
   * deja de recibir sus eventos, así que se le avisa que lo quite de su pantalla.
   */
  emitOrderLeftBranch(restaurantId: string, orderId: string, previousBranchId: string) {
    if (!this.server) return;
    for (const room of [branchKitchenRoom(restaurantId, previousBranchId), branchRoom(restaurantId, previousBranchId)]) {
      this.server.to(room).emit('order_removed', { id: orderId, restaurantId });
    }
  }
}
