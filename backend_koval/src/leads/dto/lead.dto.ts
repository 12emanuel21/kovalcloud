import { Transform } from 'class-transformer';
import { IsIn, IsNotEmpty, IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';
import { DAILY_ORDER_RANGES, LEAD_STATUSES, PLAN_INTERESTS, multiLine, singleLine, type LeadStatus } from '../lead-rules';

/** POST /public/leads — formulario "Solicitar demostración" de la landing */
export class CreateLeadDto {
  @Transform(({ value }) => singleLine(value))
  @IsString({ message: 'Escribe tu nombre' })
  @MinLength(2, { message: 'Escribe tu nombre' })
  @MaxLength(80, { message: 'El nombre es muy largo' })
  name: string;

  @Transform(({ value }) => singleLine(value))
  @IsString({ message: 'Escribe el nombre de tu restaurante' })
  @MinLength(2, { message: 'Escribe el nombre de tu restaurante' })
  @MaxLength(120, { message: 'El nombre del restaurante es muy largo' })
  restaurantName: string;

  @Transform(({ value }) => singleLine(value))
  @IsString({ message: 'Escribe tu ciudad' })
  @MinLength(2, { message: 'Escribe tu ciudad' })
  @MaxLength(80, { message: 'La ciudad es muy larga' })
  city: string;

  /** WhatsApp: 7 a 15 dígitos, se aceptan espacios, guiones, paréntesis y + */
  @IsString({ message: 'Escribe tu número de WhatsApp' })
  @IsNotEmpty({ message: 'Escribe tu número de WhatsApp' })
  @Matches(/^(?=(?:\D*\d){7,15}\D*$)\+?[\d\s().-]{7,22}$/, { message: 'Escribe un número de WhatsApp válido' })
  phone: string;

  @IsOptional()
  @IsIn(DAILY_ORDER_RANGES, { message: `Pedidos al día debe ser uno de: ${DAILY_ORDER_RANGES.join(', ')}` })
  dailyOrdersRange?: string;

  @IsOptional()
  @IsIn(PLAN_INTERESTS, { message: `El plan debe ser ${PLAN_INTERESTS.join(' o ')}` })
  planInterest?: string;

  @IsOptional()
  @Transform(({ value }) => multiLine(value))
  @IsString()
  @MaxLength(1000, { message: 'El mensaje es muy largo (máximo 1000 caracteres)' })
  message?: string;

  /** utm_source / ref de la URL (tiktok, facebook...): se normaliza en el servicio */
  @IsOptional()
  @IsString()
  @MaxLength(100)
  source?: string;

  /** Honeypot: campo oculto que solo llenan los bots. Con contenido, se descarta en silencio */
  @IsOptional()
  @IsString()
  @MaxLength(500)
  website?: string;
}

/** GET /superadmin/leads */
export class ListLeadsQueryDto {
  @IsOptional()
  @IsIn(LEAD_STATUSES, { message: `status debe ser uno de: ${LEAD_STATUSES.join(', ')}` })
  status?: LeadStatus;

  /** Búsqueda por nombre, restaurante, ciudad o teléfono */
  @IsOptional()
  @Transform(({ value }) => singleLine(value))
  @IsString()
  @MaxLength(80)
  q?: string;
}

/** PATCH /superadmin/leads/:id */
export class UpdateLeadDto {
  @IsOptional()
  @IsIn(LEAD_STATUSES, { message: `status debe ser uno de: ${LEAD_STATUSES.join(', ')}` })
  status?: LeadStatus;

  /** Notas internas del equipo comercial ("" o null las borra) */
  @IsOptional()
  @Transform(({ value }) => multiLine(value))
  @IsString()
  @MaxLength(2000, { message: 'Las notas son muy largas (máximo 2000 caracteres)' })
  notes?: string | null;
}
