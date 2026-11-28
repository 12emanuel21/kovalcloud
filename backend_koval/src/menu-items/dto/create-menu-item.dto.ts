import { IsBoolean, IsNotEmpty, IsNumber, IsOptional, IsString, IsUrl, MaxLength, Min, ValidateIf } from 'class-validator';

export class CreateMenuItemDto {
  @IsString()
  @IsNotEmpty()
  name: string;

  @IsString()
  @IsOptional()
  description?: string;

  @IsNumber()
  price: number;

  /** Precio anterior (tachado en la carta). Debe ser mayor que price; null quita la oferta */
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @IsNumber({}, { message: 'El precio anterior debe ser un número' })
  @Min(0)
  compareAtPrice?: number | null;

  /** El asistente puede sugerirlo (modos AUTO y MANUAL de Ajustes > Asistente) */
  @IsBoolean()
  @IsOptional()
  isRecommended?: boolean;

  // Enlace externo (http/https) pegado por el dueño; "" o null quita la foto. Las fotos subidas
  // las asigna POST /restaurants/:id/menu-items/:itemId/image, no este campo.
  @IsOptional()
  @ValidateIf((_, value) => value !== null && value !== '')
  @IsUrl(
    { protocols: ['http', 'https'], require_protocol: true },
    { message: 'La imagen debe ser un enlace que empiece por http:// o https://' },
  )
  @MaxLength(2048)
  imageUrl?: string | null;

  @IsBoolean()
  @IsOptional()
  isAvailable?: boolean;

  @IsString()
  @IsNotEmpty()
  restaurantId: string;

  @IsString()
  @IsNotEmpty()
  categoryId: string;
}
