import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Role } from '@prisma/client';
import { JwtAuthGuard, NO_ROUTE_POLICY_MESSAGE } from './jwt-auth.guard';
import { Roles } from '../decorators/roles.decorator';
import { SessionAccess } from '../decorators/session-access.decorator';
import { RequirePermissions } from '../../permissions/permissions.decorator';

class FakeController {
  @RequirePermissions('orders.view')
  listOrders() {}

  @RequirePermissions('orders.manage', 'orders.cancel')
  cancelOrders() {}

  @SessionAccess()
  profile() {}

  @Roles(Role.SUPERADMIN)
  platformOnly() {}

  @Roles(Role.OWNER, Role.SUPERADMIN)
  mixedRoles() {}

  unmarked() {}
}

@RequirePermissions('chats.view')
class MarkedClass {
  inherited() {}

  @SessionAccess()
  mine() {}

  @RequirePermissions('chats.view', 'chats.reply')
  override() {}
}

describe('JwtAuthGuard: política deny-by-default', () => {
  const guard = new JwtAuthGuard(new Reflector());

  const contextFor = (user: Record<string, unknown>, handler: () => void, cls: new () => unknown = FakeController) =>
    ({
      getHandler: () => handler,
      getClass: () => cls,
      switchToHttp: () => ({ getRequest: () => ({ user }) }),
    }) as unknown as ExecutionContext;

  beforeEach(() => {
    // Simula una autenticación JWT válida (passport) sin token real
    jest.spyOn(Object.getPrototypeOf(JwtAuthGuard.prototype), 'canActivate').mockResolvedValue(true);
  });

  afterEach(() => jest.restoreAllMocks());

  const kitchen = { role: Role.KITCHEN, permissions: ['orders.view'] };
  const owner = { role: Role.OWNER, permissions: ['orders.view', 'orders.manage', 'orders.cancel'] };
  const superadmin = { role: Role.SUPERADMIN, permissions: [] };

  it('con @RequirePermissions pasa solo quien tiene todos los permisos (AND), sea cual sea su rol', async () => {
    await expect(guard.canActivate(contextFor(kitchen, FakeController.prototype.listOrders))).resolves.toBe(true);
    await expect(guard.canActivate(contextFor(owner, FakeController.prototype.cancelOrders))).resolves.toBe(true);
    await expect(guard.canActivate(contextFor(kitchen, FakeController.prototype.cancelOrders))).rejects.toThrow(/orders\.manage/);
    await expect(guard.canActivate(contextFor({ role: Role.OWNER, permissions: [] }, FakeController.prototype.listOrders))).rejects.toThrow(ForbiddenException);
    await expect(guard.canActivate(contextFor({ role: Role.OWNER }, FakeController.prototype.listOrders))).rejects.toThrow(ForbiddenException);
  });

  it('el permiso puede venir de la clase y el del método lo reemplaza', async () => {
    const chatsView = { role: Role.KITCHEN, permissions: ['chats.view'] };
    await expect(guard.canActivate(contextFor(chatsView, MarkedClass.prototype.inherited, MarkedClass))).resolves.toBe(true);
    await expect(guard.canActivate(contextFor(chatsView, MarkedClass.prototype.override, MarkedClass))).rejects.toThrow(/chats\.reply/);
  });

  it('@SessionAccess del método sustituye los permisos de la clase (p. ej. cambiar la propia clave)', async () => {
    await expect(guard.canActivate(contextFor({ role: Role.KITCHEN, permissions: [] }, MarkedClass.prototype.mine, MarkedClass))).resolves.toBe(true);
    await expect(guard.canActivate(contextFor({ role: Role.KITCHEN, permissions: [] }, MarkedClass.prototype.inherited, MarkedClass))).rejects.toThrow(ForbiddenException);
  });

  it('@SessionAccess basta con estar autenticado (cualquier rol)', async () => {
    for (const user of [kitchen, owner, superadmin]) {
      await expect(guard.canActivate(contextFor(user, FakeController.prototype.profile))).resolves.toBe(true);
    }
  });

  it('@Roles(SUPERADMIN) rechaza a cualquier otro rol aunque tenga todos los permisos', async () => {
    await expect(guard.canActivate(contextFor(owner, FakeController.prototype.platformOnly))).rejects.toThrow(/SUPERADMIN/);
    await expect(guard.canActivate(contextFor(superadmin, FakeController.prototype.platformOnly))).resolves.toBe(true);
  });

  it('una ruta sin política es 403 para TODOS los roles (también OWNER); SUPERADMIN pasa', async () => {
    for (const user of [kitchen, owner]) {
      await expect(guard.canActivate(contextFor(user, FakeController.prototype.unmarked))).rejects.toThrow(NO_ROUTE_POLICY_MESSAGE);
      // @Roles(OWNER, SUPERADMIN) no cuenta como política
      await expect(guard.canActivate(contextFor(user, FakeController.prototype.mixedRoles))).rejects.toThrow(NO_ROUTE_POLICY_MESSAGE);
    }
    await expect(guard.canActivate(contextFor(superadmin, FakeController.prototype.unmarked))).resolves.toBe(true);
  });

  it('si el JWT no es válido no evalúa nada', async () => {
    jest.spyOn(Object.getPrototypeOf(JwtAuthGuard.prototype), 'canActivate').mockResolvedValue(false);
    await expect(guard.canActivate(contextFor(owner, FakeController.prototype.listOrders))).resolves.toBe(false);
  });
});
