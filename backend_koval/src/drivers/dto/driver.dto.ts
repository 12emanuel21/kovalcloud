import { PartialType } from '@nestjs/mapped-types';
import { IsBoolean, IsNotEmpty, IsOptional, IsString, IsUUID, MaxLength, ValidateIf } from 'class-validator';

export class CreateDriverDto {
  @IsString()
  @IsNotEmpty({ message: 'El nombre del repartidor es obligatorio' })
  @MaxLength(80)
  name: string;

  // Celular con o sin indicativo (3001234567 -> 573001234567); se valida en el servicio
  @IsString()
  @IsNotEmpty({ message: 'El celular del repartidor es obligatorio' })
  @MaxLength(30)
  phone: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  vehicleInfo?: string | null;

  /** Sede donde trabaja; null = cualquier sede */
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @IsUUID('all', { message: 'La sede no es válida' })
  branchId?: string | null;

  /** Habilitar opción de encuesta: al entregar, ofrece la encuesta de satisfacción al cliente */
  @IsOptional()
  @IsBoolean()
  surveyEnabled?: boolean;
}

export class UpdateDriverDto extends PartialType(CreateDriverDto) {
  // Desactivar en vez de borrar: deja de aparecer en el KDS pero conserva su historial
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}
