import type { Feature, FeatureMap } from '@/lib/plan-features';
import { hasPermission, type PermissionKey, type PermissionUser } from '@/lib/permissions';
import {
  LayoutDashboard,
  SquareMenu,
  ShoppingBag,
  MonitorPlay,
  MessageSquare,
  MessagesSquare,
  Settings,
  QrCode,
  LifeBuoy,
  CalendarDays,
  type LucideIcon,
} from 'lucide-react';

export interface NavItem {
  label: string;
  href: string;
  icon: LucideIcon;
  /** Se abre en una pestaña nueva (pantallas completas fuera del dashboard) */
  external?: boolean;
  /** Módulo del plan: sin él, la sección no aparece */
  feature?: Feature;
  /** Permiso del perfil requerido para ver la sección */
  permission: PermissionKey;
}

/**
 * Navegación principal del dashboard. Fuente única para Sidebar y TopBar.
 * `restaurantId` se usa para construir rutas que dependen del tenant (KDS).
 * Cada ítem queda si el usuario tiene su permiso Y el plan del local incluye su módulo.
 */
export function getNavItems(
  restaurantId: string | undefined,
  user: PermissionUser | null | undefined,
  features?: Partial<FeatureMap>,
): NavItem[] {
  return getAllNavItems(restaurantId).filter(
    (item) => hasPermission(user, item.permission) && (!item.feature || features?.[item.feature] !== false),
  );
}

export function getAllNavItems(restaurantId?: string): NavItem[] {
  return [
    { label: 'Vista General', href: '/dashboard', icon: LayoutDashboard, permission: 'dashboard.view' },
    { label: 'Gestión de Menú', href: '/dashboard/menu', icon: SquareMenu, permission: 'menu.view' },
    { label: 'Pedidos', href: '/dashboard/orders', icon: ShoppingBag, permission: 'orders.view' },
    { label: 'Chats', href: '/dashboard/chats', icon: MessagesSquare, permission: 'chats.view' },
    { label: 'Reservas', href: '/dashboard/reservations', icon: CalendarDays, feature: 'reservations', permission: 'reservations.manage' },
    { label: 'Códigos QR', href: '/dashboard/qr', icon: QrCode, permission: 'qr.manage' },
    {
      label: 'Monitor KDS',
      href: restaurantId ? `/kitchen/${restaurantId}` : '/kitchen/',
      icon: MonitorPlay,
      external: true,
      permission: 'kds.view',
    },
    { label: 'WhatsApp API', href: '/dashboard/whatsapp', icon: MessageSquare, permission: 'whatsapp.manage' },
    { label: 'Ajustes', href: '/dashboard/settings', icon: Settings, permission: 'settings.edit' },
    { label: 'Soporte', href: '/dashboard/support', icon: LifeBuoy, permission: 'support.use' },
  ];
}

/**
 * Un enlace está activo si coincide exactamente o si la ruta actual es una
 * subruta suya. /dashboard solo con coincidencia exacta (si no, siempre estaría activo).
 */
export function isNavItemActive(pathname: string, href: string): boolean {
  if (href === '/dashboard') return pathname === '/dashboard';
  return pathname === href || pathname.startsWith(`${href}/`);
}

/** Título de la sección actual, para la barra superior */
export function getPageTitle(pathname: string): string {
  const match = getAllNavItems().find((item) => !item.external && isNavItemActive(pathname, item.href));
  return match?.label ?? 'Dashboard';
}
