import { Transform } from 'class-transformer';
import { IsBoolean, IsEmail, IsEnum, IsNotEmpty, IsOptional, IsString, IsUUID, MaxLength, ValidateIf } from 'class-validator';
import { Role } from '@prisma/client';

/** Edición de un usuario por el SuperAdmin: solo los campos enviados */
export class UpdateAdminUserDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  // null no es válido: solo undefined omite el campo
  @ValidateIf((_, v) => v !== undefined)
  @IsString()
  @IsNotEmpty({ message: 'El nombre no puede quedar vacío' })
  @MaxLength(100)
  name?: string;

  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toLowerCase() : value))
  // null no es válido: solo undefined omite el campo
  @ValidateIf((_, v) => v !== undefined)
  @IsEmail({}, { message: 'El email no es válido' })
  email?: string;

  // null no es válido: solo undefined omite el campo
  @ValidateIf((_, v) => v !== undefined)
  @IsEnum(Role)
  role?: Role;

  // Perfil de permisos; fija el rol del usuario. null no es válido
  @ValidateIf((_, v) => v !== undefined)
  @IsUUID()
  roleProfileId?: string;

  // UUID de la sede del KDS, o null para quitarla
  @IsOptional()
  @IsUUID()
  branchId?: string | null;

  // null no es válido: solo undefined omite el campo
  @ValidateIf((_, v) => v !== undefined)
  @IsBoolean()
  isActive?: boolean;
}
