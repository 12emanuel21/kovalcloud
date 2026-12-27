import { Transform } from 'class-transformer';
import { IsEmail, IsIn, IsNotEmpty, IsString, IsUUID, MaxLength, ValidateIf, MinLength } from 'class-validator';

/** Alta de usuario por el SuperAdmin: solo OWNER o KITCHEN de un restaurante existente */
export class CreateAdminUserDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @IsNotEmpty({ message: 'El nombre no puede quedar vacío' })
  @MaxLength(100)
  name!: string;

  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toLowerCase() : value))
  @IsEmail({}, { message: 'El email no es válido' })
  email!: string;

  @IsString()
  @MinLength(8, { message: 'La contraseña debe tener al menos 8 caracteres' })
  @MaxLength(72) // límite de bcrypt
  password!: string;

  // Obligatorio salvo que llegue roleProfileId (entonces el rol sale del perfil)
  @ValidateIf((o: CreateAdminUserDto) => o.roleProfileId === undefined || o.role !== undefined)
  @IsIn(['OWNER', 'KITCHEN'], { message: 'Este endpoint no puede crear SuperAdmin' })
  role?: 'OWNER' | 'KITCHEN';

  // Perfil de permisos; fija el rol del usuario
  @ValidateIf((_, value) => value !== undefined)
  @IsUUID()
  roleProfileId?: string;

  @IsUUID()
  restaurantId!: string;

  // Solo para KITCHEN; null no es válido (se omite el campo)
  @ValidateIf((_, value) => value !== undefined)
  @IsUUID()
  branchId?: string;
}
