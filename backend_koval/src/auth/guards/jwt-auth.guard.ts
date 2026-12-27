import { ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthGuard } from '@nestjs/passport';
import { Role } from '@prisma/client';
import { resolveRoutePolicy } from '../../permissions/route-policy';
import { assertPermissions } from '../../permissions/require-permissions';

/** Mensaje cuando una ruta autenticada no declara su política de acceso (lo vigila route-policy.spec) */
export const NO_ROUTE_POLICY_MESSAGE = 'Ruta sin política de acceso';

/**
 * Autenticación JWT + política de acceso deny-by-default para TODOS los roles salvo SUPERADMIN.
 * Tras validar el token, el handler (o su clase; la del handler manda) debe declarar UNA de estas marcas:
 *  - @RequirePermissions(...keys): req.user.permissions (perfil ∩ plan, que JwtStrategy recarga de la
 *    BD en cada request) debe incluirlas todas. Se evalúa aquí, sobre req.user, sin otra consulta.
 *  - @Roles(SUPERADMIN) únicamente (rutas de plataforma): cualquier otro rol recibe 403.
 *  - @SessionAccess(): rutas de la propia sesión.
 * Sin marca -> 403. Los permisos se suman a TenantGuard/FeatureGuard/SudoGuard, no los sustituyen.
 */
@Injectable()
export class JwtAuthGuard extends AuthGuard('jwt') {
  constructor(private readonly reflector: Reflector) {
    super();
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const authenticated = (await super.canActivate(context)) as boolean;
    if (!authenticated) return false;

    const { user } = context.switchToHttp().getRequest();
    if (user?.role === Role.SUPERADMIN) return true;

    const policy = resolveRoutePolicy((key, target) => this.reflector.get(key, target as never), context.getHandler(), context.getClass());
    if (policy?.kind === 'permissions') {
      assertPermissions(user?.permissions, policy.keys);
      return true;
    }
    if (policy?.kind === 'superadmin') throw new ForbiddenException(`Se requiere uno de los siguientes roles: ${policy.roles.join(', ')}`);
    if (policy?.kind === 'session') return true;
    throw new ForbiddenException(NO_ROUTE_POLICY_MESSAGE);
  }
}
