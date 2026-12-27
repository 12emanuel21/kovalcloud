import { SetMetadata } from '@nestjs/common';

export const SESSION_ACCESS_KEY = 'sessionAccess';

/**
 * Ruta de la PROPIA sesión (perfil, 2FA propio, cambio de clave propia, módulos del plan): basta con
 * estar autenticado, sin permiso de perfil. Solo para rutas que no exponen datos del negocio.
 * Sin esta marca, @RequirePermissions ni @Roles(SUPERADMIN), JwtAuthGuard responde 403.
 */
export const SessionAccess = () => SetMetadata(SESSION_ACCESS_KEY, true);
