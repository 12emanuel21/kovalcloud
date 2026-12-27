import { Role } from '@prisma/client';

/** Permisos que justifican ver importes (totales, precios, comprobantes de pago) */
const AMOUNT_PERMISSIONS = ['pos.use', 'dashboard.view', 'reports.view', 'orders.cancel'] as const;

/**
 * Regla ÚNICA de visibilidad de importes: SUPERADMIN, o quien tenga alguno de pos.use (Caja cobra),
 * dashboard.view, reports.view u orders.cancel. Cocina (kds.view / orders.manage / inventory.manage)
 * ve qué preparar, nunca cuánto vale. Úsala en REST (recibos, listados) y en las salas de Socket.IO.
 */
export function canSeeAmounts(user: { role?: Role | string; permissions?: readonly string[] | null } | null | undefined): boolean {
  if (!user) return false;
  if (user.role === Role.SUPERADMIN) return true;
  const have = user.permissions ?? [];
  return AMOUNT_PERMISSIONS.some((key) => have.includes(key));
}
