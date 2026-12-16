/** Formato de slug/subdominio: minúsculas, números y guiones (sin guion al inicio ni al final), máx. 63 */
export const SLUG_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

/** Palabras que chocan con rutas de la app o subdominios de infraestructura: no se pueden usar como slug/subdominio */
export const RESERVED_SLUGS: readonly string[] = [
  'admin',
  'api',
  'login',
  'dashboard',
  'menu',
  'kitchen',
  'kds',
  'ticket',
  'feedback',
  'uploads',
  'videos',
  'www',
  'app',
];

export const SLUG_FORMAT_MESSAGE = 'El slug solo admite minúsculas, números y guiones (sin guion al inicio/final, máx. 63 caracteres)';
export const SUBDOMAIN_FORMAT_MESSAGE = 'El subdominio solo admite minúsculas, números y guiones (sin guion al inicio/final)';
export const RESERVED_SLUG_MESSAGE = 'Ese nombre está reservado por el sistema, elige otro';
