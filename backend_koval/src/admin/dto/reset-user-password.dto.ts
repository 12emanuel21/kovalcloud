import { IsString, MaxLength, MinLength } from 'class-validator';

/** Contraseña nueva forzada por el SuperAdmin */
export class ResetUserPasswordDto {
  @IsString()
  @MinLength(8, { message: 'La contraseña debe tener al menos 8 caracteres' })
  @MaxLength(72) // límite de bcrypt
  password!: string;
}
