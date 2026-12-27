import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Role } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { PrismaService } from '../prisma/prisma.service';
import { OrdersGateway } from '../orders/orders.gateway';
import { resolveTenantFilter } from '../auth/tenant-access';
import { TwoFactorAuthService } from '../auth/two-factor-auth.service';
import { AuthService } from '../auth/auth.service';
import { CreateEmployeeDto } from './dto/create-employee.dto';
import { defaultProfileIdForRole } from '../permissions/system-profiles';
import { assertBranchOf } from '../branches/branch-ownership';
import { assertCanManageTarget, assertTeamManager, teamTargetSelect, type TeamManager as Manager } from './team-access';

/** Campos que se devuelven de un empleado (nunca la contraseña ni el secreto 2FA) */
const employeeSelect = {
  id: true,
  name: true,
  email: true,
  role: true,
  isActive: true,
  restaurantId: true,
  branchId: true,
  createdAt: true,
} as const;

/**
 * Gestión del equipo de un restaurante (cuentas KITCHEN), para quien tenga team.manage.
 * - Gestor de restaurante: solo empleados KITCHEN de su propio restaurante (y de su sede, si la tiene);
 *   nunca OWNER, a sí mismo ni cuentas con más permisos que él (ver team-access.ts).
 * - SUPERADMIN: cualquier restaurante; nunca otro SUPERADMIN.
 */
@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ordersGateway: OrdersGateway,
    private readonly twoFactorAuth: TwoFactorAuthService,
    private readonly authService: AuthService,
  ) {}

  async listEmployees(user: Manager, requestedRestaurantId?: string) {
    assertTeamManager(user);
    const restaurantId = resolveTenantFilter(user, requestedRestaurantId);
    return this.prisma.user.findMany({
      where: { role: Role.KITCHEN, ...(restaurantId ? { restaurantId } : {}), ...(user.branchId ? { branchId: user.branchId } : {}) },
      select: employeeSelect,
      orderBy: { createdAt: 'asc' },
    });
  }

  async createEmployee(user: Manager, dto: CreateEmployeeDto) {
    assertTeamManager(user);
    const restaurantId = resolveTenantFilter(user, dto.restaurantId);
    if (!restaurantId) {
      throw new BadRequestException('Indica el restaurantId del empleado');
    }

    const restaurant = await this.prisma.restaurant.findUnique({ where: { id: restaurantId }, select: { id: true } });
    if (!restaurant) throw new NotFoundException('El restaurante indicado no existe');

    const email = dto.email.toLowerCase().trim();
    const existing = await this.prisma.user.findUnique({ where: { email }, select: { id: true } });
    if (existing) throw new ConflictException('El correo electrónico ya se encuentra registrado');
    // Con sede asignada, el gestor solo crea cuentas de su sede (el cuerpo no decide)
    const branchId = user.branchId ?? dto.branchId;
    await assertBranchOf(this.prisma, restaurantId, branchId);

    return this.prisma.user.create({
      data: {
        name: dto.name.trim(),
        email,
        password: await bcrypt.hash(dto.password, 10),
        role: Role.KITCHEN,
        roleProfileId: defaultProfileIdForRole(Role.KITCHEN),
        restaurantId,
        ...(branchId ? { branchId } : {}),
      },
      select: employeeSelect,
    });
  }

  /**
   * Sede de una cuenta de cocina (multisede). OWNER: solo cocinas de su restaurante (otro -> 404).
   * Los KDS abiertos de esa cuenta pasan a la sala de la nueva sede en el acto.
   */
  async updateBranch(user: Manager, targetId: string, branchId: string | null) {
    assertTeamManager(user);
    // Un gestor con sede no reasigna sedes (podría sacarse a sí mismo o a otro de su aislamiento)
    if (user.branchId) throw new ForbiddenException('Tu cuenta está limitada a una sede: no puedes reasignar sedes');
    const target = await this.prisma.user.findUnique({ where: { id: targetId }, select: teamTargetSelect });
    if (!target || target.role !== Role.KITCHEN) throw new NotFoundException('Empleado no encontrado');
    assertCanManageTarget(user, target);
    await assertBranchOf(this.prisma, target.restaurantId, branchId);

    const updated = await this.prisma.user.update({
      where: { id: targetId },
      data: { branchId },
      select: employeeSelect,
    });
    this.ordersGateway.moveUserToBranch(targetId, branchId);
    return updated;
  }

  async updateStatus(user: Manager, targetId: string, isActive: boolean) {
    assertTeamManager(user);
    if (targetId === user.id) {
      throw new ForbiddenException('No puedes cambiar el acceso de tu propia cuenta');
    }
    const target = await this.prisma.user.findUnique({ where: { id: targetId }, select: teamTargetSelect });
    if (user.role === Role.SUPERADMIN && target?.role === Role.SUPERADMIN) {
      throw new ForbiddenException('No se puede modificar el acceso de un SUPERADMIN');
    }
    if (user.role === Role.SUPERADMIN && !target) throw new NotFoundException('Usuario no encontrado');
    assertCanManageTarget(user, target);

    const updated = await this.prisma.user.update({
      where: { id: targetId },
      data: { isActive },
      select: employeeSelect,
    });

    // Revocación inmediata: los JWT ya fallan en la siguiente petición (JwtStrategy
    // consulta isActive); los WebSockets abiertos (KDS) se cierran ahora mismo.
    if (!isActive) this.ordersGateway.disconnectUser(targetId);

    return updated;
  }

  /**
   * Nueva contraseña para una cuenta KITCHEN. Gestor de restaurante: solo de su restaurante (otro -> 404)
   * y sin escalada (ver team-access.ts); SUPERADMIN: de cualquiera. Con 2FA activo en la cuenta del gestor exige Sudo Mode.
   * Cierra las sesiones abiertas del empleado (JWT anteriores y WebSockets del KDS).
   */
  async resetEmployeePassword(user: Manager, targetId: string, password: string, sudoToken?: string | string[]) {
    assertTeamManager(user);
    if (user.isTwoFactorEnabled) {
      await this.twoFactorAuth.assertSudo({ user: { id: user.id, isTwoFactorEnabled: true }, sudoToken });
    }

    const target = await this.prisma.user.findUnique({ where: { id: targetId }, select: teamTargetSelect });
    if (target && user.role === Role.SUPERADMIN && target.role !== Role.KITCHEN) {
      throw new ForbiddenException('Solo puedes cambiar la contraseña del personal de cocina');
    }
    assertCanManageTarget(user, target);

    const updated = await this.prisma.user.update({
      where: { id: targetId },
      data: { password: await bcrypt.hash(password, 10), passwordChangedAt: new Date() },
      select: employeeSelect,
    });
    this.ordersGateway.disconnectUser(targetId, 'Tu contraseña cambió: inicia sesión de nuevo');
    return updated;
  }

  /**
   * Cualquier usuario cambia su propia contraseña. Exige la actual o, si la cuenta tiene 2FA,
   * Sudo Mode. Cierra todas sus sesiones (otros dispositivos y el KDS) y devuelve un token nuevo
   * para que la sesión desde la que se cambió siga abierta.
   */
  async changeOwnPassword(
    userId: string,
    dto: { currentPassword?: string; newPassword: string },
    sudoToken?: string | string[],
  ) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, email: true, role: true, restaurantId: true, password: true, isTwoFactorEnabled: true },
    });
    if (!user) throw new NotFoundException('Usuario no encontrado');

    if (dto.currentPassword) {
      if (!(await bcrypt.compare(dto.currentPassword, user.password))) {
        // 400 y no 401: el frontend cierra la sesión ante un 401
        throw new BadRequestException('La contraseña actual no es correcta');
      }
    } else if (user.isTwoFactorEnabled) {
      await this.twoFactorAuth.assertSudo({ user, sudoToken });
    } else {
      throw new BadRequestException('Ingresa tu contraseña actual');
    }
    if (await bcrypt.compare(dto.newPassword, user.password)) {
      throw new BadRequestException('La nueva contraseña debe ser distinta de la actual');
    }

    await this.prisma.user.update({
      where: { id: user.id },
      data: { password: await bcrypt.hash(dto.newPassword, 10), passwordChangedAt: new Date() },
    });
    this.ordersGateway.disconnectUser(user.id, 'Tu contraseña cambió: inicia sesión de nuevo');
    return { accessToken: await this.authService.issueAccessToken(user) };
  }
}
