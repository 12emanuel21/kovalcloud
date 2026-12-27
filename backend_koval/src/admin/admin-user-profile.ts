import { BadRequestException } from '@nestjs/common';
import { Role } from '@prisma/client';
import type { PrismaService } from '../prisma/prisma.service';
import { defaultProfileIdForRole } from '../permissions/system-profiles';

export interface ProfileAssignment {
  role: Role;
  /** undefined = no tocar el perfil actual del usuario */
  roleProfileId?: string;
}

/**
 * Rol y perfil de un usuario a partir de lo que pidió el SuperAdmin:
 * - roleProfileId: el perfil debe existir y `role` = su baseRole (si llega un role distinto: 400).
 * - solo role (compatibilidad): perfil del sistema equivalente; si es el rol que el usuario ya
 *   tiene, el perfil actual se conserva.
 * - ninguno: undefined (sin cambios).
 */
export async function resolveProfileAssignment(
  prisma: PrismaService,
  input: { role?: Role; roleProfileId?: string },
  current?: { role: Role },
): Promise<ProfileAssignment | undefined> {
  if (input.roleProfileId !== undefined) {
    const profile = await prisma.roleProfile.findUnique({ where: { id: input.roleProfileId }, select: { id: true, baseRole: true } });
    if (!profile) throw new BadRequestException('El perfil indicado no existe');
    if (input.role !== undefined && input.role !== profile.baseRole) {
      throw new BadRequestException('El rol no coincide con el rol base del perfil');
    }
    return { role: profile.baseRole, roleProfileId: profile.id };
  }
  if (input.role === undefined) return undefined;
  if (current && current.role === input.role) return { role: input.role };
  const id = defaultProfileIdForRole(input.role);
  return { role: input.role, ...(id && { roleProfileId: id }) };
}
