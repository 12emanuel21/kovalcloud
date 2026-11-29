import { Transform } from 'class-transformer';
import { IsBoolean, IsInt, IsOptional, IsString, IsUUID, Max, MaxLength, Min, MinLength, ValidateIf } from 'class-validator';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

/** Mesa del local: número/nombre, sillas y etiqueta ("Pareja", "Familiar", "Terraza") */
export class CreateTableDto {
  @Transform(trim)
  @IsString()
  @MinLength(1, { message: 'Escribe el número o nombre de la mesa' })
  @MaxLength(30)
  number: string;

  @IsInt({ message: 'Las sillas deben ser un número entero' })
  @Min(1, { message: 'La mesa debe tener al menos 1 silla' })
  @Max(50)
  seats: number;

  @IsOptional()
  @Transform(trim)
  @ValidateIf((_, value) => value !== null)
  @IsString()
  @MaxLength(40)
  label?: string | null;

  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @IsUUID('all', { message: 'La sede no es válida' })
  branchId?: string | null;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class UpdateTableDto {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(30)
  number?: string;

  @IsOptional()
  @IsInt({ message: 'Las sillas deben ser un número entero' })
  @Min(1, { message: 'La mesa debe tener al menos 1 silla' })
  @Max(50)
  seats?: number;

  @IsOptional()
  @Transform(trim)
  @ValidateIf((_, value) => value !== null)
  @IsString()
  @MaxLength(40)
  label?: string | null;

  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @IsUUID('all', { message: 'La sede no es válida' })
  branchId?: string | null;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

/** Confirmar una reserva (opcionalmente en otra mesa) */
export class ConfirmReservationDto {
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @IsUUID('all', { message: 'La mesa no es válida' })
  tableId?: string | null;
}

export class RejectReservationDto {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(200)
  reason?: string;
}
