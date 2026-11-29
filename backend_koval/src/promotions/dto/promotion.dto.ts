import { Transform } from 'class-transformer';
import { IsBoolean, IsIn, IsOptional, IsString, MaxLength, MinLength, ValidateIf } from 'class-validator';
import { PROMOTION_MESSAGE_MAX, PROMOTION_TITLE_MAX, PROMOTION_TRIGGERS, type PromotionTrigger } from '../promotion-engine';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const TRIGGER_MESSAGE = `El momento debe ser uno de: ${PROMOTION_TRIGGERS.join(', ')}`;

/** Promoción "gancho" del local (Ajustes > Promociones) */
export class CreatePromotionDto {
  @Transform(trim)
  @IsString()
  @MinLength(2, { message: 'Escribe un título para la promoción' })
  @MaxLength(PROMOTION_TITLE_MAX)
  title: string;

  @Transform(trim)
  @IsString()
  @MinLength(10, { message: 'Escribe el mensaje que verá el cliente' })
  @MaxLength(PROMOTION_MESSAGE_MAX, { message: `El mensaje admite hasta ${PROMOTION_MESSAGE_MAX} caracteres` })
  messageTemplate: string;

  @IsIn(PROMOTION_TRIGGERS, { message: TRIGGER_MESSAGE })
  triggerType: PromotionTrigger;

  @IsOptional()
  @Transform(trim)
  @ValidateIf((_, value) => value !== null)
  @IsString()
  @MaxLength(60)
  categoryName?: string | null;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class UpdatePromotionDto {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MinLength(2, { message: 'Escribe un título para la promoción' })
  @MaxLength(PROMOTION_TITLE_MAX)
  title?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MinLength(10, { message: 'Escribe el mensaje que verá el cliente' })
  @MaxLength(PROMOTION_MESSAGE_MAX, { message: `El mensaje admite hasta ${PROMOTION_MESSAGE_MAX} caracteres` })
  messageTemplate?: string;

  @IsOptional()
  @IsIn(PROMOTION_TRIGGERS, { message: TRIGGER_MESSAGE })
  triggerType?: PromotionTrigger;

  @IsOptional()
  @Transform(trim)
  @ValidateIf((_, value) => value !== null)
  @IsString()
  @MaxLength(60)
  categoryName?: string | null;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}
