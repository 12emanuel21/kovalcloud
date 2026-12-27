import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, Role } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { OrdersGateway } from '../orders/orders.gateway';
import { TwoFactorAuthService, type SudoCredentials } from '../auth/two-factor-auth.service';
import { groupedCatalog } from '../permissions/permissions.catalog';
import { ADMIN_PROFILE_SLUG } from '../permissions/system-profiles';
import type { CreateRoleProfileDto, UpdateRoleProfileDto } from './dto/role-profile.dto';
import { normalizePermissions, slugify } from './role-profile-rules';

const profileSelect = {
  id: true,
  slug: true,
  name: true,
  description: true,
  baseRole: true,
  homePath: true,
  permissions: true,
  isSystem: true,
  createdAt: true,
  updatedAt: true,
  _count: { select: { users: true } },
} as const;

const DUPLICATE = 'Ya existe un perfil con ese nombre o slug';

const isCode = (error: unknown, code: string) => error instanceof Prisma.PrismaClientKnownRequestError && error.code === code;

/** Gestión de perfiles de rol (permisos por perfil) para el SuperAdmin */
@Injectable()
export class AdminRolesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly twoFactorAuth: TwoFactorAuthService,
    private readonly ordersGateway: OrdersGateway,
  ) {}

  async list() {
    const profiles = await this.prisma.roleProfile.findMany({
      select: profileSelect,
      orderBy: [{ isSystem: 'desc' }, { name: 'asc' }],
    });
    return { catalog: groupedCatalog(), profiles };
  }

  async create(dto: CreateRoleProfileDto, sudo: SudoCredentials) {
    // Se MANTIENE el bloqueo de baseRole OWNER aunque todos los endpoints de restaurante ya se
    // autorizan por permisos: "el dueño" sigue identificándose por role === OWNER en el alta/edición
    // del dueño del restaurante (admin.service: owner = usuario OWNER del local) y en el listado de
    // restaurantes, que asumen UN dueño por local. Un perfil personalizado con base OWNER crearía
    // varios "dueños" ambiguos. Revisar cuando esas rutas pasen a identificar al dueño por perfil.
    if (dto.baseRole === 'OWNER') {
      throw new BadRequestException('Los perfiles personalizados solo pueden usar el rol base Cocina (KITCHEN)');
    }
    await this.assertSudo(sudo);
    const slug = dto.slug ?? slugify(dto.name);
    const permissions = normalizePermissions(dto.permissions);
    await this.assertUnique(dto.name, slug);
    try {
      return await this.prisma.roleProfile.create({
        data: {
          slug,
          name: dto.name,
          ...(dto.description !== undefined && { description: dto.description }),
          baseRole: (dto.baseRole ?? 'KITCHEN') as Role,
          homePath: dto.homePath,
          permissions,
          isSystem: false,
        },
        select: profileSelect,
      });
    } catch (error) {
      if (isCode(error, 'P2002')) throw new ConflictException(DUPLICATE);
      throw error;
    }
  }

  async update(id: string, dto: UpdateRoleProfileDto, sudo: SudoCredentials) {
    await this.assertSudo(sudo);
    const profile = await this.findOrFail(id);
    if (dto.permissions !== undefined && profile.slug === ADMIN_PROFILE_SLUG) {
      throw new BadRequestException('Los permisos del Administrador no se pueden recortar');
    }
    const permissions = dto.permissions !== undefined ? normalizePermissions(dto.permissions) : undefined;
    if (permissions && profile.isSystem && permissions.length === 0) {
      throw new BadRequestException('Un perfil del sistema debe conservar al menos un permiso');
    }
    if (dto.name !== undefined && dto.name !== profile.name) await this.assertUnique(dto.name, null, id);

    const data: Prisma.RoleProfileUpdateInput = {
      ...(dto.name !== undefined && { name: dto.name }),
      ...(dto.description !== undefined && { description: dto.description }),
      ...(dto.homePath !== undefined && { homePath: dto.homePath }),
      ...(permissions !== undefined && { permissions }),
    };
    if (!Object.keys(data).length) throw new BadRequestException('Indica al menos un campo para actualizar');
    try {
      const updated = await this.prisma.roleProfile.update({ where: { id }, data, select: profileSelect });
      // Permisos / pantalla de inicio nuevos: los sockets abiertos de sus usuarios se cierran para que
      // reconecten con las salas que les corresponden (la API ya lee el perfil de la BD en cada request)
      if (permissions !== undefined || dto.homePath !== undefined) await this.disconnectProfileUsers(id);
      return updated;
    } catch (error) {
      if (isCode(error, 'P2002')) throw new ConflictException(DUPLICATE);
      throw error;
    }
  }

  async remove(id: string, sudo: SudoCredentials) {
    await this.assertSudo(sudo);
    const profile = await this.findOrFail(id);
    if (profile.isSystem) throw new ConflictException('Los perfiles del sistema no se pueden borrar');
    const users = await this.prisma.user.count({ where: { roleProfileId: id } });
    if (users > 0) throw new ConflictException(this.assignedMessage(users));
    try {
      await this.prisma.roleProfile.delete({ where: { id }, select: { id: true } });
    } catch (error) {
      // Alguien asignó el perfil entre el conteo y el borrado (FK Restrict)
      if (isCode(error, 'P2003')) throw new ConflictException('El perfil tiene usuarios asignados; reasígnalos antes de borrarlo');
      throw error;
    }
    return { ok: true };
  }

  private async disconnectProfileUsers(profileId: string) {
    const users = await this.prisma.user.findMany({ where: { roleProfileId: profileId }, select: { id: true } });
    for (const { id } of users) this.ordersGateway.disconnectUser(id, 'Tus permisos cambiaron: inicia sesión de nuevo');
  }

  private assignedMessage(n: number) {
    return `El perfil tiene ${n} usuarios asignados; reasígnalos antes de borrarlo`;
  }

  private async assertSudo(sudo: SudoCredentials) {
    if (sudo.user.isTwoFactorEnabled) await this.twoFactorAuth.assertSudo(sudo);
  }

  private async findOrFail(id: string) {
    const profile = await this.prisma.roleProfile.findUnique({ where: { id }, select: { id: true, slug: true, name: true, isSystem: true } });
    if (!profile) throw new NotFoundException('Perfil no encontrado');
    return profile;
  }

  /** Nombre (sin distinguir mayúsculas) o slug repetidos -> 409 */
  private async assertUnique(name: string, slug: string | null, excludeId?: string) {
    const or: Prisma.RoleProfileWhereInput[] = [{ name: { equals: name, mode: 'insensitive' } }];
    if (slug) or.push({ slug });
    const taken = await this.prisma.roleProfile.findFirst({
      where: { OR: or, ...(excludeId && { id: { not: excludeId } }) },
      select: { id: true },
    });
    if (taken) throw new ConflictException(DUPLICATE);
  }
}
