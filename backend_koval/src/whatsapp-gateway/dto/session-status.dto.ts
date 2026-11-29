import { IsIn, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min } from 'class-validator';
import { BAILEYS_STATES, type BaileysState } from '../../health/system-health';

/**
 * Aviso del microservicio Baileys sobre el estado de la sesión (Radar de Catástrofes): conectada,
 * desconectada (logged out, 401, bloqueo), esperando QR o reintentando.
 */
export class SessionStatusDto {
  @IsString()
  @Matches(/^[A-Za-z0-9_-]{1,64}$/, { message: 'restaurantId inválido' })
  restaurantId: string;

  @IsIn(BAILEYS_STATES, { message: `state debe ser uno de: ${BAILEYS_STATES.join(', ')}` })
  state: BaileysState;

  /** SESSION_DISCONNECTED, SESSION_BLOCKED, SESSION_REPLACED, QR_REQUIRED, CONNECTION_UNSTABLE */
  @IsOptional()
  @IsString()
  @Matches(/^[A-Z0-9_]{2,40}$/, { message: 'code inválido' })
  code?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  reason?: string | null;

  @IsOptional()
  @IsInt()
  @Min(100)
  @Max(999)
  statusCode?: number | null;
}
