/** Integración HTTP: perfiles vs endpoints reales, revocación inmediata y aislamiento de tenant */
import { INestApplication } from '@nestjs/common';
import { Role } from '@prisma/client';
import request from 'supertest';
import { REST_A, REST_B, newWorld, startApp, tokenFor, type World } from './http-harness.spec';

const CAJA = ['pos.use', 'orders.view', 'orders.manage', 'menu.view'];
type Verb = 'get' | 'post' | 'patch' | 'delete';

describe('permisos por perfil: endpoints reales (JwtStrategy + JwtAuthGuard + Tenant/Feature)', () => {
  let app: INestApplication;
  let world: World;
  const call = (verb: Verb, url: string, body: object = {}, token = tokenFor()) =>
    request(app.getHttpServer())[verb](url).set('Authorization', `Bearer ${token}`).send(body);
  afterEach(async () => app?.close());

  describe('perfil Caja', () => {
    beforeEach(async () => { world = newWorld(CAJA, { slug: 'caja' }); app = await startApp(world); });

    it.each<[string, Verb, string, object]>([
      ['GET /orders', 'get', '/orders', {}],
      ['PATCH /orders/:id/status (PREPARING)', 'patch', '/orders/o1/status', { status: 'PREPARING' }],
      ['PATCH /orders/:id (orders.manage + pos.use)', 'patch', '/orders/o1', {}],
      ['POST /orders/:id/confirm-payment', 'post', '/orders/o1/confirm-payment', {}],
      ['PATCH /menu-items/:id/toggle-availability', 'patch', '/menu-items/m1/toggle-availability', { isAvailable: false }],
    ])('200 en %s', async (_n, verb, url, body) => {
      await call(verb, url, body).expect(200);
    });

    it.each<[string, Verb, string]>([
      ['crear producto (menu.edit)', 'post', '/menu-items'],
      ['editar producto (menu.edit)', 'patch', '/menu-items/m1'],
      ['stock (inventory.manage)', 'patch', '/menu-items/m1/stock'],
      ['chats', 'get', `/restaurants/${REST_A}/chats`],
      ['ajustes del restaurante', 'patch', `/restaurants/${REST_A}`],
      ['equipo', 'get', '/users'],
      ['crear empleado', 'post', '/users'],
      ['whatsapp-gateway status', 'get', '/whatsapp-gateway/status'],
      ['whatsapp-gateway connect', 'post', '/whatsapp-gateway/connect'],
      ['métricas', 'get', '/orders/metrics'],
      ['exportar Excel', 'get', '/orders/export/excel'],
      ['borrar pedido (orders.cancel)', 'delete', '/orders/o1'],
    ])('403 en %s', async (_n, verb, url) => {
      await call(verb, url).expect(403);
      expect(world.calls).not.toHaveBeenCalled();
    });

    it('403 al cambiar el estado a CANCELLED (exige orders.cancel) y 200 si el perfil lo tiene', async () => {
      const res = await call('patch', '/orders/o1/status', { status: 'CANCELLED' }).expect(403);
      expect(res.body.message).toContain('orders.cancel');
      world.user.permissions = [...CAJA, 'orders.cancel'];
      await call('patch', '/orders/o1/status', { status: 'CANCELLED' }).expect(200);
    });
  });

  describe('perfil Cocina', () => {
    it('403 en editar pedido y confirmar pago (exigen pos.use); 200 en cambiar estado', async () => {
      world = newWorld(['kds.view', 'orders.view', 'orders.manage', 'menu.view', 'inventory.manage'], { slug: 'cocina' });
      app = await startApp(world);
      await call('patch', '/orders/o1').expect(403);
      await call('post', '/orders/o1/confirm-payment').expect(403);
      await call('patch', '/orders/o1/status', { status: 'PREPARING' }).expect(200);
    });
  });

  describe('perfil personalizado (chats.view + chats.reply)', () => {
    beforeEach(async () => { world = newWorld(['chats.view', 'chats.reply']); app = await startApp(world); });

    it('200 en chats y 403 en pedidos', async () => {
      await call('get', `/restaurants/${REST_A}/chats`).expect(200);
      await call('get', '/orders').expect(403);
      await call('patch', '/orders/o1/status', { status: 'PREPARING' }).expect(403);
    });

    it('solo chats.view: puede leer pero no responder (exige chats.view + chats.reply)', async () => {
      world.user.permissions = ['chats.view'];
      await call('get', `/restaurants/${REST_A}/chats`).expect(200);
      await call('post', `/restaurants/${REST_A}/chats/573000000000/messages`, { text: 'hola' }).expect(403);
    });
  });

  describe('revocación inmediata con el MISMO token', () => {
    it('quitar el permiso en el perfil da 403 en la siguiente petición, sin reloguear', async () => {
      world = newWorld(CAJA, { slug: 'caja' });
      app = await startApp(world);
      const token = tokenFor();
      await call('get', '/orders', {}, token).expect(200);
      world.user.permissions = CAJA.filter((p) => p !== 'orders.view');
      await call('get', '/orders', {}, token).expect(403);
      world.user.permissions = CAJA;
      await call('get', '/orders', {}, token).expect(200);
    });

    it('cambiar a un perfil distinto o desactivar al usuario también surte efecto al instante', async () => {
      world = newWorld(CAJA, { slug: 'caja' });
      app = await startApp(world);
      const token = tokenFor();
      await call('patch', '/orders/o1/status', { status: 'PREPARING' }, token).expect(200);
      world.user.permissions = ['orders.view'];
      await call('patch', '/orders/o1/status', { status: 'PREPARING' }, token).expect(403);
      world.user.isActive = false;
      await call('get', '/orders', {}, token).expect(401);
    });
  });

  describe('aislamiento de tenant (usuario con todos los permisos del restaurante A)', () => {
    beforeEach(async () => { world = newWorld([], { role: Role.OWNER, slug: 'admin' }); app = await startApp(world); });
    const owner = () => tokenFor(Role.OWNER);

    it.each<[Verb, string]>([
      ['get', `/restaurants/${REST_B}/chats`],
      ['patch', `/restaurants/${REST_B}`],
      ['get', `/restaurants/${REST_B}/features`],
      ['get', `/restaurants/${REST_B}/tables`],
      ['get', `/restaurants/${REST_B}/reservations`],
      ['get', `/orders/metrics?restaurantId=${REST_B}`],
      ['get', `/orders?restaurantId=${REST_B}`],
      ['get', `/whatsapp-gateway/status?restaurantId=${REST_B}`],
    ])('403 en %s %s (restaurante B)', async (verb, url) => {
      await call(verb, url, {}, owner()).expect(403);
    });

    it('lo mismo en el restaurante propio responde 200', async () => {
      await call('get', `/restaurants/${REST_A}/chats`, {}, owner()).expect(200);
      await call('get', `/restaurants/${REST_A}/features`, {}, owner()).expect(200);
      await call('get', `/orders/metrics?restaurantId=${REST_A}`, {}, owner()).expect(200);
    });
  });
});
