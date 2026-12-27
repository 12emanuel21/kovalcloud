import type { Socket } from 'socket.io';
import type { PrismaService } from '../prisma/prisma.service';
import type { TenantUser } from '../auth/tenant-access';
import { effectivePermissions } from '../permissions/effective-permissions';
import { resolveFeatures } from '../plans/plan-features';
import { restaurantRoom, roomsFor } from './socket-rooms';

export type SocketUser = TenantUser & { id: string };

/** Recarga desde la BD al usuario del socket con sus permisos efectivos (perfil ∩ plan); null si ya no puede entrar */
export async function loadSocketUser(prisma: PrismaService, userId: string): Promise<{ user: SocketUser; passwordChangedAt: Date | null } | null> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      role: true,
      restaurantId: true,
      branchId: true,
      isActive: true,
      passwordChangedAt: true,
      roleProfile: { select: { slug: true, permissions: true } },
      restaurant: { select: { planTier: true, enabledFeatures: true } },
    },
  });
  if (!user?.isActive) return null;
  const permissions = effectivePermissions({
    role: user.role,
    roleProfile: user.roleProfile,
    features: user.restaurant ? resolveFeatures(user.restaurant) : null,
  });
  const socketUser = { id: user.id, role: user.role, restaurantId: user.restaurantId, branchId: user.branchId ?? null, permissions };
  return { user: socketUser, passwordChangedAt: user.passwordChangedAt };
}

/**
 * Sustituye al usuario del socket y, si ya estaba en salas del restaurante, lo saca de todas y lo sube
 * a las que le corresponden ahora (sin cerrar la conexión).
 */
export function applyRooms(client: Socket, updated: SocketUser) {
  const previous = client.data.user as SocketUser | undefined;
  client.data.user = updated;
  const restaurantId = previous?.restaurantId;
  if (!restaurantId) return;
  const prefix = restaurantRoom(restaurantId);
  const joined = [...client.rooms].filter((room) => room === prefix || room.startsWith(`${prefix}_`));
  if (joined.length === 0) return;
  for (const room of joined) void client.leave(room);
  for (const room of roomsFor(updated, restaurantId)) void client.join(room);
}
