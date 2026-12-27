import { Transform } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsIn, IsNotEmpty, IsOptional, IsString, Matches, MaxLength, ValidateIf } from 'class-validator';

/** Rutas de inicio permitidas para un perfil */
export const HOME_PATHS = ['/dashboard', '/dashboard/orders', '/caja', '/kitchen'] as const;

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

/** Alta de un perfil de rol (SuperAdmin). Las keys de permisos se validan contra el catálogo en el servicio */
export class CreateRoleProfileDto {
  @Transform(trim)
  @IsString()
  @IsNotEmpty({ message: 'El nombre no puede quedar vacío' })
  @MaxLength(60)
  name!: string;

  // Si falta se genera a partir del nombre
  @Transform(trim)
  @IsOptional()
  @Matches(/^[a-z0-9-]{2,40}$/, { message: 'El slug solo admite minúsculas, números y guiones (2 a 40 caracteres)' })
  slug?: string;

  @Transform(trim)
  @IsOptional()
  @IsString()
  @MaxLength(200)
  description?: string;

  // SUPERADMIN no se puede asignar a un perfil
  @IsOptional()
  @IsIn(['OWNER', 'KITCHEN'], { message: 'El rol base debe ser OWNER o KITCHEN' })
  baseRole?: 'OWNER' | 'KITCHEN';

  @IsIn(HOME_PATHS, { message: `homePath debe ser uno de: ${HOME_PATHS.join(', ')}` })
  homePath!: (typeof HOME_PATHS)[number];

  @IsArray()
  @ArrayMaxSize(100)
  @IsString({ each: true })
  permissions!: string[];
}

/** Edición de un perfil: baseRole y slug no son editables (no están en el DTO) */
export class UpdateRoleProfileDto {
  @Transform(trim)
  @ValidateIf((_, v) => v !== undefined)
  @IsString()
  @IsNotEmpty({ message: 'El nombre no puede quedar vacío' })
  @MaxLength(60)
  name?: string;

  @Transform(trim)
  @IsOptional()
  @IsString()
  @MaxLength(200)
  description?: string;

  @ValidateIf((_, v) => v !== undefined)
  @IsIn(HOME_PATHS, { message: `homePath debe ser uno de: ${HOME_PATHS.join(', ')}` })
  homePath?: (typeof HOME_PATHS)[number];

  @ValidateIf((_, v) => v !== undefined)
  @IsArray()
  @ArrayMaxSize(100)
  @IsString({ each: true })
  permissions?: string[];
}
