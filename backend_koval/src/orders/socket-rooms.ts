import { Role } from '@prisma/client';
import { canSeeAmounts } from '../permissions/can-see-amounts';
import { hasPermissions } from '../permissions/require-permissions';

/** Usuario autenticado del socket: lo que decide sus salas (cargado de la BD, nunca del cliente) */
export interface RoomUser {
  role: Role;
  branchId?: string | null;
  permissions?: readonly string[] | null;
}

/** Sala con importes: todos los pedidos del restaurante */
export const restaurantRoom = (restaurantId: string) => `restaurant_${restaurantId}`;
/** Sala con importes de una sede (usuarios con sede que pueden ver importes, p. ej. Caja de una sede) */
export const branchRoom = (restaurantId: string, branchId: string) => `restaurant_${restaurantId}_branch_${branchId}`;
/** Sala del personal de cocina: recibe los mismos eventos, sin datos financieros */
export const kitchenRoom = (restaurantId: string) => `restaurant_${restaurantId}_kitchen`;
/** Cocina de una sede (multisede): solo los pedidos de esa sede, sin datos financieros */
export const branchKitchenRoom = (restaurantId: string, branchId: string) => `restaurant_${restaurantId}_kitchen_${branchId}`;
/** Avisos de chats de WhatsApp (mensaje entrante, chat que necesita a una persona): solo chats.view */
export const chatsRoom = (restaurantId: string) => `restaurant_${restaurantId}_chats`;
/** Reservas nuevas o con cambio de estado: solo reservations.manage */
export const reservationsRoom = (restaurantId: string) => `restaurant_${restaurantId}_reservations`;
/** Alertas de stock (poco / agotado): inventory.manage o menu.view (quien repone o decide qué ofrecer) */
export const stockRoom = (restaurantId: string) => `restaurant_${restaurantId}_stock`;

/** Entrar al socket de pedidos exige ver pedidos o la pantalla de cocina */
export const canJoinOrders = (user: RoomUser): boolean =>
  user.role === Role.SUPERADMIN || hasPermissions(user.permissions, 'orders.view') || hasPermissions(user.permissions, 'kds.view');

/**
 * Salas a las que el SERVIDOR sube a un usuario según sus permisos (el cliente solo pide entrar):
 *  - pedidos con importes (restaurant_<id>, o la de su sede) solo si canSeeAmounts; si no, cocina / cocina de su sede;
 *  - chats, reservas y stock en salas propias.
 */
export function roomsFor(user: RoomUser, restaurantId: string): string[] {
  const branchId = user.branchId || null;
  const rooms: string[] = [];
  if (canSeeAmounts(user)) rooms.push(branchId ? branchRoom(restaurantId, branchId) : restaurantRoom(restaurantId));
  else rooms.push(branchId ? branchKitchenRoom(restaurantId, branchId) : kitchenRoom(restaurantId));
  const has = (key: Parameters<typeof hasPermissions>[1]) => user.role === Role.SUPERADMIN || hasPermissions(user.permissions, key);
  if (has('chats.view')) rooms.push(chatsRoom(restaurantId));
  if (has('reservations.manage')) rooms.push(reservationsRoom(restaurantId));
  if (has('inventory.manage') || has('menu.view')) rooms.push(stockRoom(restaurantId));
  return rooms;
}
