/** Integración HTTP: recorte por plan (perfil ∩ plan) y rutas sin política (deny-by-default) */
import { INestApplication } from '@nestjs/common';
import { Role } from '@prisma/client';
import request from 'supertest';
import { REST_A, newWorld, startApp, tokenFor, type World } from './http-harness.spec';

const MARCADOS = ['dashboard.view', 'orders.view', 'menu.view', 'reports.view', 'reservations.manage', 'inventory.manage'];
const RUTAS: Array<['get' | 'patch', string]> = [
  ['get', '/orders/metrics'],
  ['get', '/orders/export/excel'],
  ['get', `/restaurants/${REST_A}/tables`],
  ['get', `/restaurants/${REST_A}/reservations`],
  ['patch', '/menu-items/m1/stock'],
];

describe('permisos recortados por plan', () => {
  let app: INestApplication;
  let world: World;
  const call = (verb: 'get' | 'patch', url: string, token = tokenFor()) =>
    request(app.getHttpServer())[verb](url).set('Authorization', `Bearer ${token}`).send({});
  afterEach(async () => app?.close());

  it('plan PLUS: reports.view / reservations.manage / inventory.manage marcados pero 403 en métricas, export, reservas y stock', async () => {
    world = newWorld(MARCADOS, {}, 'PLUS');
    app = await startApp(world);
    for (const [verb, url] of RUTAS) await call(verb, url).expect(403);
    await call('get', '/orders').expect(200); // lo que el plan sí incluye sigue funcionando
    expect(world.calls).not.toHaveBeenCalledWith('orders.metrics');
  });

  it('PLUS con enabledFeatures que habilita analytics, reservations y stockTracking: 200', async () => {
    world = newWorld(MARCADOS, {}, 'PLUS');
    world.restaurants[REST_A].enabledFeatures = { analytics: true, reservations: true, stockTracking: true };
    app = await startApp(world);
    for (const [verb, url] of RUTAS) await call(verb, url).expect(200);
  });

  it('PRO habilita todo; quitar un módulo por override lo recorta en la siguiente petición con el mismo token', async () => {
    world = newWorld(MARCADOS, {}, 'PRO');
    app = await startApp(world);
    const token = tokenFor();
    await call('get', '/orders/metrics', token).expect(200);
    world.restaurants[REST_A].enabledFeatures = { analytics: false };
    await call('get', '/orders/metrics', token).expect(403);
  });

  it('el plan recorta incluso al dueño con perfil admin (todos los permisos)', async () => {
    world = newWorld([], { role: Role.OWNER, slug: 'admin' }, 'PLUS');
    app = await startApp(world);
    const owner = tokenFor(Role.OWNER);
    await call('get', '/orders/metrics', owner).expect(403);
    await call('get', `/restaurants/${REST_A}/reservations`, owner).expect(403);
    await call('get', '/orders', owner).expect(200);
  });
});

describe('ninguna ruta autenticada queda abierta', () => {
  let app: INestApplication;
  const get = (url: string, role: Role, restaurantId: string | null) =>
    request(app.getHttpServer()).get(url).set('Authorization', `Bearer ${tokenFor(role, restaurantId)}`);
  afterEach(async () => app?.close());

  it('handler sin marca: 403 incluso a OWNER con todos los permisos; SUPERADMIN pasa; sesión pasa a cualquiera', async () => {
    const world = newWorld([], { role: Role.OWNER, slug: 'admin' });
    app = await startApp(world);
    const res = await get('/probe/sin-marca', Role.OWNER, REST_A).expect(403);
    expect(res.body.message).toBe('Ruta sin política de acceso');
    await get('/probe/sesion', Role.OWNER, REST_A).expect(200);
    world.user = { ...world.user, role: Role.SUPERADMIN, restaurantId: null, slug: null };
    await get('/probe/sin-marca', Role.SUPERADMIN, null).expect(200);
  });

  it('sin token: 401 en rutas protegidas', async () => {
    app = await startApp(newWorld([]));
    await request(app.getHttpServer()).get('/probe/sesion').expect(401);
    await request(app.getHttpServer()).get('/probe/sin-marca').expect(401);
  });
});
