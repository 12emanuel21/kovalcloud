import { IsBoolean, IsInt, IsOptional, Max, Min, ValidateIf } from 'class-validator';

export const MAX_STOCK_QUANTITY = 100_000;

/**
 * PATCH /menu-items/:id/stock: ajuste rápido del stock del día (dueño o cocina). delta (+1 / -1)
 * suma o resta de forma atómica, sin pisar los descuentos de pedidos que lleguen al mismo tiempo;
 * stockQuantity fija la cantidad exacta (el conteo de la mañana).
 */
export class UpdateStockDto {
  @IsOptional()
  @IsBoolean()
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

  @IsOptional()
  @IsInt({ message: 'El ajuste debe ser un número entero' })
  @Min(-1000)
  @Max(1000)
  delta?: number;
}
