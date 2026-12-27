import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Role } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { resolveFeatures } from '../plans/plan-features';
import { effectivePermissions } from './effective-permissions';
import { PERMISSIONS_KEY } from './permissions.decorator';
import { PERMISSIONS, type PermissionKey } from './permissions.catalog';

const labelOf = (key: PermissionKey) => PERMISSIONS.find((p) => p.key === key)?.label ?? key;

/**
 * Autoriza por permisos del perfil. Va DESPUÉS de JwtAuthGuard. Perfil y plan se leen de la BD en
 * cada request (como JwtStrategy): un cambio de perfil o de plan aplica sin sesiones obsoletas.
 * Sin @RequirePermissions no decide. SUPERADMIN pasa siempre.
 */
@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const required = this.reflector.getAllAndOverride<PermissionKey[] | undefined>(PERMISSIONS_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!required || required.length === 0) return true;

    const { user } = context.switchToHttp().getRequest();
    if (!user?.id) throw new ForbiddenException('No tienes permisos para realizar esta acción');
    if (user.role === Role.SUPERADMIN) return true;

    const current = await this.prisma.user.findUnique({
      where: { id: user.id },
      select: {
        role: true,
        roleProfile: { select: { slug: true, permissions: true } },
        restaurant: { select: { planTier: true, enabledFeatures: true } },
      },
    });
    if (!current) throw new ForbiddenException('No tienes permisos para realizar esta acción');
    if (current.role === Role.SUPERADMIN) return true;

    const granted = new Set<string>(
      effectivePermissions({
        role: current.role,
        roleProfile: current.roleProfile,
        features: current.restaurant ? resolveFeatures(current.restaurant) : null,
      }),
    );
    const missing = required.filter((key) => !granted.has(key));
    if (missing.length > 0) {
      throw new ForbiddenException(`Tu perfil no tiene el permiso requerido: ${missing.map((k) => `${labelOf(k)} (${k})`).join(', ')}`);
    }
    return true;
  }
}
