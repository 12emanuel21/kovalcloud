import { IsBoolean, IsInt, IsNotEmpty, IsNumber, IsOptional, IsString, IsUrl, Max, MaxLength, Min, ValidateIf } from 'class-validator';
import { MAX_STOCK_QUANTITY } from './update-stock.dto';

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

  /** Controlar unidades disponibles hoy (false = ilimitado) */
  @IsBoolean()
  @IsOptional()
  trackStock?: boolean;

  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @IsInt({ message: 'La cantidad debe ser un número entero' })
  @Min(0, { message: 'La cantidad no puede ser negativa' })
  @Max(MAX_STOCK_QUANTITY)
  stockQuantity?: number | null;

  @IsOptional()
  @IsInt({ message: 'El aviso de pocas unidades debe ser un número entero' })
  @Min(0)
  @Max(10_000)
  lowStockThreshold?: number;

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
