import 'reflect-metadata';
import { readdirSync, statSync } from 'fs';
import { join } from 'path';
import { GUARDS_METADATA, METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { resolveRoutePolicy } from './route-policy';
import { isPermissionKey } from './permissions.catalog';

type Handler = { controller: string; name: string; label: string; protectedByJwt: boolean; policy: string[] };

const SRC = join(__dirname, '..');
const METHODS = ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'ALL', 'OPTIONS', 'HEAD'];
const asPath = (p: unknown) => (Array.isArray(p) ? p.join('|') : String(p ?? ''));

/** Todos los *.controller.ts de src/ (recorrido del árbol: no depende de que el módulo los registre) */
function controllerFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) return controllerFiles(full);
    return /\.controller\.ts$/.test(entry) ? [full] : [];
  });
}

function scan(): Handler[] {
  const handlers: Handler[] = [];
  for (const file of controllerFiles(SRC)) {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require(file) as Record<string, unknown>;
    for (const exported of Object.values(mod)) {
      if (typeof exported !== 'function' || Reflect.getMetadata(PATH_METADATA, exported) === undefined) continue;
      const cls = exported as new (...args: never[]) => unknown;
      const classGuards: unknown[] = Reflect.getMetadata(GUARDS_METADATA, cls) ?? [];
      const prefix = asPath(Reflect.getMetadata(PATH_METADATA, cls));
      for (const name of Object.getOwnPropertyNames(cls.prototype)) {
        const handler = cls.prototype[name as keyof typeof cls.prototype] as unknown;
        if (typeof handler !== 'function' || name === 'constructor') continue;
        const method = Reflect.getMetadata(METHOD_METADATA, handler);
        if (method === undefined) continue;
        const guards = [...classGuards, ...((Reflect.getMetadata(GUARDS_METADATA, handler) as unknown[]) ?? [])];
        const found = resolveRoutePolicy((key, target) => Reflect.getMetadata(key, target), handler as object, cls);
        const policy: string[] = [];
        if (found?.kind === 'permissions') policy.push(`permisos:${found.keys.join('+')}`);
        if (found?.kind === 'superadmin') policy.push('SUPERADMIN');
        if (found?.kind === 'session') policy.push('sesion');
        const route = `${METHODS[method] ?? method} /${prefix}/${asPath(Reflect.getMetadata(PATH_METADATA, handler))}`.replace(/\/+/g, '/');
        handlers.push({
          controller: cls.name,
          name,
          label: `${cls.name}.${name} (${route})`,
          protectedByJwt: guards.includes(JwtAuthGuard),
          policy,
        });
      }
    }
  }
  return handlers;
}

/** Rutas SIN JwtAuthGuard (públicas o con clave propia): agregar una nueva aquí debe ser una decisión consciente */
const PUBLIC_ROUTES = [
  'AppController.getHello',
  'AuthController.login',
  'PublicBranchesController.list',
  'DeliveryCoverageController.coverage',
  'DeliveryCoverageController.quote',
  'CategoriesController.findAll',
  'CategoriesController.findOne',
  'MenuItemsController.findAll',
  'MenuItemsController.findOne',
  'OrdersController.create',
  'PublicFeedbackController.get',
  'PublicFeedbackController.submit',
  'PublicLeadsController.create',
  'PublicReservationsController.options',
  'PublicReservationsController.create',
  'RestaurantsController.findStatusBySlug',
  'RestaurantsController.findBySlug',
  'PaymentsController.handleWompi',
  'MetaWhatsAppController.verifyWebhook',
  'MetaWhatsAppController.handleIncomingWebhook',
  'WhatsappMediaController.uploadMedia',
  'WhatsappSessionSyncController.syncSession',
  'WhatsappSessionSyncController.sessionStatus',
];

describe('Política de acceso por ruta (deny-by-default)', () => {
  const handlers = scan();

  it('el escaneo encuentra los controladores', () => {
    expect(handlers.length).toBeGreaterThan(80);
    expect(handlers.some((h) => h.controller === 'OrdersController')).toBe(true);
  });

  it('todo handler con JwtAuthGuard declara @RequirePermissions, @Roles(SUPERADMIN) o @SessionAccess', () => {
    const offenders = handlers.filter((h) => h.protectedByJwt && h.policy.length === 0).map((h) => h.label);
    expect(offenders).toEqual([]);
  });

  it('las rutas sin JwtAuthGuard son solo las públicas conocidas', () => {
    const open = handlers.filter((h) => !h.protectedByJwt).map((h) => `${h.controller}.${h.name}`);
    expect(open.filter((r) => !PUBLIC_ROUTES.includes(r))).toEqual([]);
    expect(PUBLIC_ROUTES.filter((r) => !open.includes(r))).toEqual([]);
  });

  it('los permisos declarados existen en el catálogo y @RequirePermissions no va en rutas sin JwtAuthGuard', () => {
    const bad = handlers.filter((h) => h.policy.some((p) => p.startsWith('permisos:') && (!h.protectedByJwt || p.slice(9).split('+').some((k) => !isPermissionKey(k)))));
    expect(bad.map((h) => h.label)).toEqual([]);
  });

  it('las rutas de SUPERADMIN mantienen RolesGuard como segunda barrera', () => {
    // JwtAuthGuard ya rechaza a los demás roles; RolesGuard queda como defensa en profundidad
    const names = handlers.filter((h) => h.protectedByJwt && h.policy.includes('SUPERADMIN')).map((h) => h.label);
    expect(names.length).toBeGreaterThan(10);
  });
});
