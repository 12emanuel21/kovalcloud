import { Transform } from 'class-transformer';
import { IsEmail, IsNotEmpty, IsNotIn, IsOptional, IsString, Matches, MinLength } from 'class-validator';
import { RESERVED_SLUGS, RESERVED_SLUG_MESSAGE, SLUG_FORMAT_MESSAGE, SLUG_PATTERN, SUBDOMAIN_FORMAT_MESSAGE } from '../reserved-slugs';

const toLowerTrim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().toLowerCase() : value);

export class CreateRestaurantDto {
  @IsString()
  @IsNotEmpty()
  name: string; // Ej: "Pizzería Nápoles"

  @Transform(toLowerTrim)
  @IsString()
  @IsNotEmpty()
  @Matches(SLUG_PATTERN, { message: SLUG_FORMAT_MESSAGE })
  @IsNotIn(RESERVED_SLUGS, { message: RESERVED_SLUG_MESSAGE })
  slug: string; // Ej: "pizzeria-napoles"

  @IsOptional()
  @Transform(toLowerTrim)
  @Matches(SLUG_PATTERN, { message: SUBDOMAIN_FORMAT_MESSAGE })
  @IsNotIn(RESERVED_SLUGS, { message: RESERVED_SLUG_MESSAGE })
  subdomain?: string; // Ej: "pizzeria-napoles" (por defecto = slug)

  @IsEmail()
  ownerEmail: string; // Correo del dueño

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  ownerName?: string; // Nombre del dueño (por defecto: "Dueño de {name}")

  @IsString()
  @MinLength(6)
  ownerPassword: string; // Contraseña del dueño

  @IsString()
  @IsNotEmpty()
  planId: string; // "plan-cloud-base" o "plan-on-premise"
}
