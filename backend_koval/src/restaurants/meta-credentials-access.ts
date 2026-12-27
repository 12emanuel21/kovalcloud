import { ForbiddenException } from '@nestjs/common';
import { Role } from '@prisma/client';
import { hasPermissions } from '../permissions/require-permissions';

/** Credenciales de Meta (WhatsApp Cloud API) dentro de PATCH /restaurants/:id */
const META_CREDENTIAL_FIELDS = ['whatsappToken', 'whatsappPhoneId', 'whatsappWabaId', 'whatsappVerifyToken', 'metaAppSecret'] as const;

/**
 * PATCH /restaurants/:id exige settings.edit; además, tocar las credenciales de Meta exige
 * whatsapp.manage (SUPERADMIN pasa). Así quien solo edita ajustes no puede cambiar el canal de WhatsApp.
 */
export function assertMetaCredentialsAccess(
  user: { role: Role; permissions?: readonly string[] | null },
  dto: Partial<Record<(typeof META_CREDENTIAL_FIELDS)[number], unknown>>,
): void {
  if (user.role === Role.SUPERADMIN) return;
  if (!META_CREDENTIAL_FIELDS.some((field) => dto[field] !== undefined)) return;
  if (!hasPermissions(user.permissions, 'whatsapp.manage')) {
    throw new ForbiddenException('Tu perfil no tiene el permiso requerido: Gestionar la conexión de WhatsApp (whatsapp.manage)');
  }
}
