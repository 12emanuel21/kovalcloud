import { IsInt, IsOptional, Max, Min, ValidateIf } from 'class-validator';

/** Perfil comercial del local (SuperAdmin): dimensiona el consumo de IA. null borra el dato */
export class UpdateRestaurantProfileDto {
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @IsInt({ message: 'Los pedidos diarios estimados deben ser un número entero' })
  @Min(0)
  @Max(100_000)
  estimatedDailyOrders?: number | null;

  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @IsInt({ message: 'Las mesas deben ser un número entero' })
  @Min(0)
  @Max(10_000)
  declaredTableCount?: number | null;
}
