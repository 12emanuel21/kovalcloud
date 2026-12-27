import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, Role } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { PrismaService } from '../prisma/prisma.service';
import { OrdersGateway } from '../orders/orders.gateway';
import { TwoFactorAuthService, type SudoCredentials } from '../auth/two-factor-auth.service';
import type { ListAdminUsersQuery } from './dto/list-admin-users.query';
import type { CreateAdminUserDto } from './dto/create-admin-user.dto';
import type { UpdateAdminUserDto } from './dto/update-admin-user.dto';
import { resolveProfileAssignment } from './admin-user-profile';

const BCRYPT_ROUNDS = 10;

/** Select explícito: nunca password, twoFactorSecret ni tokens */
const adminUserSelect = {
  id: true,
  name: true,
  email: true,
  role: true,
  isActive: true,
  isTwoFactorEnabled: true,
  createdAt: true,
  restaurant: { select: { id: true, name: true, slug: true } },
  branch: { select: { id: true, name: true } },
  roleProfile: { select: { id: true, slug: true, name: true, homePath: true } },
} as const;

/** Gestión global de usuarios para el SuperAdmin */
@Injectable()
export class AdminUsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ordersGateway: OrdersGateway,
    private readonly twoFactorAuth: TwoFactorAuthService,
  ) {}

  async list(query: ListAdminUsersQuery) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 25;
    const contains = (field: string) => ({ [field]: { contains: query.search, mode: 'insensitive' as const } });
    const where: Prisma.UserWhereInput = {
      ...(query.role && { role: query.role }),
      ...(query.restaurantId && { restaurantId: query.restaurantId }),
      ...(query.roleProfileId && { roleProfileId: query.roleProfileId }),
      ...(query.search && {
        OR: [
          contains('name'),
          contains('email'),
          { restaurant: { is: contains('name') } },
          { restaurant: { is: contains('slug') } },
        ],
      }),
    };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.user.findMany({
        where,
        select: adminUserSelect,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.user.count({ where }),
    ]);
    return { items, total, page, limit };
  }

  async create(dto: CreateAdminUserDto, sudo: SudoCredentials) {
    if (sudo.user.isTwoFactorEnabled) await this.twoFactorAuth.assertSudo(sudo);
    const restaurant = await this.prisma.restaurant.findUnique({ where: { id: dto.restaurantId }, select: { id: true } });
    if (!restaurant) throw new NotFoundException('Restaurante no encontrado');
    const assign = await resolveProfileAssignment(this.prisma, dto);
    if (!assign) throw new BadRequestException('Indica el rol o el perfil del usuario');
    if (dto.branchId && assign.role !== Role.KITCHEN) {
      throw new BadRequestException('Solo las cuentas de cocina pueden tener sede');
    }
    if (dto.branchId) await this.assertActiveBranch(dto.branchId, restaurant.id);
    const taken = await this.prisma.user.findUnique({ where: { email: dto.email }, select: { id: true } });
    if (taken) throw new ConflictException('El email ya está registrado por otro usuario');

    try {
      return await this.prisma.user.create({
        data: {
          name: dto.name,
          email: dto.email,
          password: await bcrypt.hash(dto.password, BCRYPT_ROUNDS),
          role: assign.role,
          ...(assign.roleProfileId && { roleProfileId: assign.roleProfileId }),
          isActive: true,
          restaurantId: restaurant.id,
          ...(dto.branchId && { branchId: dto.branchId }),
        },
        select: adminUserSelect,
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException('El email ya está registrado por otro usuario');
      }
      throw error;
    }
  }

  /** La sede debe existir, estar activa y ser del restaurante indicado */
  private async assertActiveBranch(branchId: string, restaurantId: string) {
    const branch = await this.prisma.branch.findFirst({
      where: { id: branchId, restaurantId, isActive: true },
      select: { id: true },
    });
    if (!branch) throw new BadRequestException('La sede no existe, está inactiva o es de otro restaurante');
  }

  async update(actorId: string, targetId: string, dto: UpdateAdminUserDto, sudo: SudoCredentials) {
    if (sudo.user.isTwoFactorEnabled) await this.twoFactorAuth.assertSudo(sudo);
    const target = await this.findTarget(targetId);

    const isSuper = target.role === Role.SUPERADMIN;
    if (dto.role === Role.SUPERADMIN) {
      throw new BadRequestException('Este endpoint no puede asignar el rol SUPERADMIN');
    }
    const assign = await resolveProfileAssignment(this.prisma, dto, target);
    if (assign !== undefined && (isSuper || !target.restaurantId)) {
      if (target.id === actorId) throw new BadRequestException('No puedes cambiar tu propio rol');
      throw new BadRequestException('No se puede cambiar el rol de un SUPERADMIN');
    }
    if (dto.isActive === false) {
      if (target.id === actorId) throw new BadRequestException('No puedes desactivar tu propia cuenta');
    }

    const finalRole = assign?.role ?? target.role;
    if (dto.branchId && (finalRole !== Role.KITCHEN || !target.restaurantId)) {
      throw new BadRequestException('Solo las cuentas de cocina pueden tener sede');
    }
    if (dto.branchId) await this.assertActiveBranch(dto.branchId, target.restaurantId!);
    if (dto.email !== undefined && dto.email !== target.email) {
      const taken = await this.prisma.user.findFirst({ where: { email: dto.email, id: { not: target.id } }, select: { id: true } });
      if (taken) throw new ConflictException('El email ya está registrado por otro usuario');
    }

    const roleChanged = assign !== undefined && assign.role !== target.role;
    // Mismo rol base pero otro perfil (Caja <-> Cocina): también cambian sus permisos y salas de socket
    const profileChanged = roleChanged || (assign?.roleProfileId !== undefined && assign.roleProfileId !== target.roleProfileId);
    // Un OWNER no tiene sede de cocina
    const branchId = roleChanged && finalRole === Role.OWNER ? null : dto.branchId;
    const data: Prisma.UserUncheckedUpdateInput = {
      ...(dto.name !== undefined && { name: dto.name }),
      ...(dto.email !== undefined && { email: dto.email }),
      ...(assign && { role: assign.role }),
      ...(assign?.roleProfileId && { roleProfileId: assign.roleProfileId }),
      ...(dto.isActive !== undefined && { isActive: dto.isActive }),
      ...(branchId !== undefined && { branchId }),
    };
    if (!Object.keys(data).length) throw new BadRequestException('Indica al menos un campo para actualizar');

    try {
      // Desactivar a un SUPERADMIN activo: chequeo + update atómicos (Serializable)
      const guardLastSuper = dto.isActive === false && isSuper && target.isActive;
      const updated = guardLastSuper
        ? await this.deactivateSuperAdmin(target.id, data)
        : await this.prisma.user.update({ where: { id: target.id }, data, select: adminUserSelect });
      // Los efectos en sockets solo ocurren tras el éxito del update en BD
      if (dto.isActive === false) {
        this.ordersGateway.disconnectUser(target.id);
      } else if (roleChanged) {
        // El rol base cambió: se cierra la sesión para que reconecte con el nuevo
        this.ordersGateway.disconnectUser(target.id, 'Tu rol cambió: inicia sesión de nuevo');
      } else if (profileChanged) {
        // Mismo rol base, otro perfil: se recalculan permisos y salas sin cerrar la sesión
        await this.ordersGateway.refreshUserRooms([target.id]);
      } else if (branchId !== undefined && finalRole === Role.KITCHEN) {
        this.ordersGateway.moveUserToBranch(target.id, branchId);
      }
      return updated;
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException('El email ya está registrado por otro usuario');
      }
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2034') {
        throw new ConflictException('Otra operación modificó a los SuperAdmin; intenta de nuevo');
      }
      throw error;
    }
  }

  /** Cuenta otros SUPERADMIN activos y actualiza en una sola tx Serializable; si no hay otros, revierte con 400 */
  private deactivateSuperAdmin(targetId: string, data: Prisma.UserUncheckedUpdateInput) {
    return this.prisma.$transaction(
      async (tx) => {
        const others = await tx.user.count({ where: { role: Role.SUPERADMIN, isActive: true, id: { not: targetId } } });
        if (others === 0) throw new BadRequestException('No se puede desactivar al último SUPERADMIN activo');
        return tx.user.update({ where: { id: targetId }, data, select: adminUserSelect });
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  }

  async resetPassword(actorId: string, targetId: string, password: string, sudo: SudoCredentials) {
    if (sudo.user.isTwoFactorEnabled) await this.twoFactorAuth.assertSudo(sudo);
    if (targetId === actorId) {
      throw new BadRequestException('Para cambiar tu propia contraseña usa tu perfil con la clave actual');
    }
    const target = await this.findTarget(targetId);
    await this.prisma.user.update({
      where: { id: target.id },
      data: { password: await bcrypt.hash(password, BCRYPT_ROUNDS), passwordChangedAt: new Date() },
      select: { id: true },
    });
    this.ordersGateway.disconnectUser(target.id, 'Tu contraseña cambió: inicia sesión de nuevo');
    return { ok: true };
  }

  private async findTarget(id: string) {
    const target = await this.prisma.user.findUnique({
      where: { id },
      select: { id: true, email: true, role: true, isActive: true, restaurantId: true, roleProfileId: true },
    });
    if (!target) throw new NotFoundException('Usuario no encontrado');
    return target;
  }
}
