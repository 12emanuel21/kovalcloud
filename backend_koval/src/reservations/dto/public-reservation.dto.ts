import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { PREORDER_MAX_LINES, PREORDER_MAX_QUANTITY } from '../reservation-preorder';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

export class SharedPreOrderLineDto {
  @IsUUID('all', { message: 'Producto no válido' })
  menuItemId: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(PREORDER_MAX_QUANTITY)
  quantity?: number;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  notes?: string | null;
}

export class SeatPreOrderLineDto extends SharedPreOrderLineDto {
  @IsInt({ message: 'El puesto debe ser un número' })
  @Min(1)
  @Max(50)
  seatNumber: number;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  guestName?: string | null;
}

export class PreOrderDto {
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(PREORDER_MAX_LINES)
  @ValidateNested({ each: true })
  @Type(() => SharedPreOrderLineDto)
  shared?: SharedPreOrderLineDto[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(PREORDER_MAX_LINES)
  @ValidateNested({ each: true })
  @Type(() => SeatPreOrderLineDto)
  seats?: SeatPreOrderLineDto[];
}

/** POST /public/menu/:slug/reservations (formulario web; sin precios: salen del menú) */
export class CreatePublicReservationDto {
  @Transform(trim)
  @IsString()
  @MinLength(2, { message: 'Escribe tu nombre' })
  @MaxLength(80)
  customerName: string;

  @Transform(trim)
  @IsString()
  @MinLength(7, { message: 'Escribe tu celular de WhatsApp' })
  @MaxLength(30)
  customerPhone: string;

  @IsInt({ message: 'Indica cuántas personas son' })
  @Min(1)
  @Max(50)
  partySize: number;

  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'La fecha debe tener el formato AAAA-MM-DD' })
  date: string;

  @Matches(/^([01]\d|2[0-3]):[0-5]\d$/, { message: 'La hora debe tener el formato HH:MM' })
  time: string;

  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @IsUUID('all', { message: 'La sede no es válida' })
  branchId?: string | null;

  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @IsUUID('all', { message: 'La mesa no es válida' })
  tableId?: string | null;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(300)
  notes?: string | null;

  @IsOptional()
  @ValidateNested()
  @Type(() => PreOrderDto)
  preOrder?: PreOrderDto | null;
}
