import { Transform } from 'class-transformer';
import { IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';

/** Respuesta del cliente: estrellas de 1 a 5 y comentario opcional */
export class SubmitFeedbackDto {
  @IsInt({ message: 'Elige de 1 a 5 estrellas' })
  @Min(1, { message: 'Elige de 1 a 5 estrellas' })
  @Max(5, { message: 'Elige de 1 a 5 estrellas' })
  rating: number;

  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MaxLength(500, { message: 'El comentario admite hasta 500 caracteres' })
  comment?: string | null;
}
