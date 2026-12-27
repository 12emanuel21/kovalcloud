import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { Role } from '@prisma/client';
import { hasPermissions } from '../permissions/require-permissions';

/** Usuario que opera pedidos: rol, sede (aislamiento) y permisos efectivos */
export type OrderActor = { role: Role; branchId?: string | null; permissions?: readonly string[] | null };

/** Sede a la que se limita el usuario (cualquier perfil con sede asignada); null = todas. Nunca viene del cliente. */
export const branchScopeOf = (user: Pick<OrderActor, 'branchId'>): string | null => user.branchId ?? null;

/** Un usuario con sede solo opera pedidos de su sede: los de otra sede responden 404 */
export function assertOrderBranch(user: Pick<OrderActor, 'branchId'>, order: { branchId?: string | null }): void {
  const scope = branchScopeOf(user);
  if (scope && order.branchId !== scope) throw new NotFoundException('Pedido no encontrado');
}

/** Pasar un pedido a CANCELLED exige además orders.cancel (SUPERADMIN pasa siempre) */
export function assertCanSetStatus(user: OrderActor, status: string | undefined): void {
  if (status !== 'CANCELLED' || user.role === Role.SUPERADMIN) return;
  if (!hasPermissions(user.permissions, 'orders.cancel')) {
    throw new ForbiddenException('Tu perfil no tiene el permiso requerido: Cancelar pedidos (orders.cancel)');
  }
}

/** Filtro Prisma de sede para listados y reportes: { branchId } si el usuario tiene sede, {} si ve todas */
export const branchWhere = (user: Pick<OrderActor, 'branchId'>): { branchId?: string } => {
  const scope = branchScopeOf(user);
  return scope ? { branchId: scope } : {};
};
