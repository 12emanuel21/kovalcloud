import type { Feature } from '../plans/plan-features';

/** Grupos del catálogo, en el orden en que se muestran en el editor de perfiles */
export const PERMISSION_GROUPS = [
  'Panel y Reportes',
  'Pedidos',
  'Caja Rápida (POS)',
  'Cocina (KDS)',
  'Menú e Inventario',
  'WhatsApp y Chats',
  'Salón',
  'Administración',
] as const;
export type PermissionGroup = (typeof PERMISSION_GROUPS)[number];

export interface PermissionDef {
  readonly key: string;
  readonly label: string;
  readonly group: PermissionGroup;
  /** Módulo del plan que debe tener el restaurante; si no lo tiene, el permiso no aplica */
  readonly requiredFeature?: Feature;
}

/** Catálogo cerrado de permisos: la única fuente de verdad (perfiles, guard, login y editor) */
export const PERMISSIONS = [
  { key: 'dashboard.view', label: 'Ver el panel principal', group: 'Panel y Reportes' },
  { key: 'reports.view', label: 'Ver reportes y analítica', group: 'Panel y Reportes', requiredFeature: 'analytics' },
  { key: 'orders.view', label: 'Ver pedidos', group: 'Pedidos' },
  { key: 'orders.manage', label: 'Gestionar pedidos (cambiar estado, despachar, archivar)', group: 'Pedidos' },
  { key: 'orders.cancel', label: 'Cancelar pedidos', group: 'Pedidos' },
  { key: 'pos.use', label: 'Usar la Caja Rápida', group: 'Caja Rápida (POS)' },
  { key: 'kds.view', label: 'Ver la pantalla de cocina', group: 'Cocina (KDS)' },
  { key: 'menu.view', label: 'Ver el menú', group: 'Menú e Inventario' },
  { key: 'menu.edit', label: 'Editar el menú', group: 'Menú e Inventario' },
  { key: 'inventory.manage', label: 'Gestionar el stock diario', group: 'Menú e Inventario', requiredFeature: 'stockTracking' },
  { key: 'chats.view', label: 'Ver chats de clientes', group: 'WhatsApp y Chats' },
  { key: 'chats.reply', label: 'Responder chats de clientes', group: 'WhatsApp y Chats' },
  { key: 'whatsapp.manage', label: 'Gestionar la conexión de WhatsApp', group: 'WhatsApp y Chats' },
  { key: 'qr.manage', label: 'Gestionar códigos QR', group: 'Salón' },
  { key: 'reservations.manage', label: 'Gestionar reservas', group: 'Salón', requiredFeature: 'reservations' },
  { key: 'settings.edit', label: 'Editar los ajustes del restaurante', group: 'Administración' },
  { key: 'team.manage', label: 'Gestionar el equipo', group: 'Administración' },
  { key: 'support.use', label: 'Usar soporte', group: 'Administración' },
] as const satisfies readonly PermissionDef[];

export type PermissionKey = (typeof PERMISSIONS)[number]['key'];

export const ALL_PERMISSION_KEYS: readonly PermissionKey[] = PERMISSIONS.map((p) => p.key);

const KEY_SET: ReadonlySet<string> = new Set(ALL_PERMISSION_KEYS);

export const isPermissionKey = (value: unknown): value is PermissionKey => typeof value === 'string' && KEY_SET.has(value);

/** Catálogo agrupado para el editor: [{ group, permissions: [{ key, label, requiredFeature? }] }] */
export function groupedCatalog() {
  return PERMISSION_GROUPS.map((group) => ({
    group,
    permissions: (PERMISSIONS as readonly PermissionDef[])
      .filter((p) => p.group === group)
      .map(({ key, label, requiredFeature }) => ({ key, label, ...(requiredFeature && { requiredFeature }) })),
  })).filter((g) => g.permissions.length > 0);
}
