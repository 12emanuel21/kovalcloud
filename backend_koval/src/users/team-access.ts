import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { Role } from '@prisma/client';
import type { TenantUser } from '../auth/tenant-access';
import { effectivePermissions } from '../permissions/effective-permissions';
import { hasPermissions } from '../permissions/require-permissions';

export type TeamManager = TenantUser & { id: string; isTwoFactorEnabled?: boolean };

/** Datos del empleado objetivo que necesitan las reglas anti-escalada */
export interface TeamTarget {
  id: string;
  role: Role;
  restaurantId: string | null;
  branchId?: string | null;
  roleProfile?: { slug: string; permissions: readonly string[] } | null;
}

/** Selección de Prisma para cargar al objetivo con las reglas de abajo */
export const teamTargetSelect = {
  id: true,
  role: true,
  restaurantId: true,
  branchId: true,
  roleProfile: { select: { slug: true, permissions: true } },
} as const;

/** Gestionar el equipo exige team.manage (SUPERADMIN pasa); el controlador ya lo exige, esto es defensa en profundidad */
export function assertTeamManager(user: TeamManager): void {
  if (user.role === Role.SUPERADMIN) return;
  if (!hasPermissions(user.permissions, 'team.manage')) {
    throw new ForbiddenException('No tienes permisos para gestionar el equipo');
  }
}

/**
 * Reglas sin escalada de privilegios sobre una cuenta del equipo (todas con 404 para no revelar
 * cuentas ajenas). SUPERADMIN: solo se le prohíbe tocar a otro SUPERADMIN (lo valida el servicio).
 * Cualquier otro gestor (aunque tenga team.manage):
 *  - solo cuentas de su propio restaurante y de rol KITCHEN: jamás OWNER ni SUPERADMIN;
 *  - nunca su propia cuenta (rol, estado, sede o clave se gestionan por otras vías);
 *  - nunca una cuenta con permisos que él mismo no tiene (no puede ascender ni reactivar a alguien más poderoso);
 *  - con sede asignada, solo cuentas de esa misma sede.
 */
export function assertCanManageTarget(manager: TeamManager, target: TeamTarget | null): asserts target is TeamTarget & { restaurantId: string } {
  if (!target || !target.restaurantId) throw new NotFoundException('Empleado no encontrado');
  if (manager.role === Role.SUPERADMIN) return;
  if (target.restaurantId !== manager.restaurantId) throw new NotFoundException('Empleado no encontrado');
  if (target.role !== Role.KITCHEN) {
    throw new ForbiddenException('Solo puedes gestionar cuentas del personal operativo, nunca del dueño');
  }
  if (target.id === manager.id) throw new ForbiddenException('No puedes gestionar tu propia cuenta desde el equipo');
  if (manager.branchId && target.branchId !== manager.branchId) throw new NotFoundException('Empleado no encontrado');
  const targetPermissions = effectivePermissions({ role: target.role, roleProfile: target.roleProfile ?? null });
  if (!targetPermissions.every((key) => hasPermissions(manager.permissions, key))) {
    throw new ForbiddenException('No puedes gestionar una cuenta con más permisos que tu perfil');
  }
}
