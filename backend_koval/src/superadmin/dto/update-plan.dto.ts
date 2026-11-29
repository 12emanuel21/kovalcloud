import { IsIn, IsObject, IsOptional } from 'class-validator';
import { PLAN_TIERS, type FeatureMap, type PlanTier } from '../../plans/plan-features';

/** PATCH /superadmin/restaurants/:id/plan */
export class UpdatePlanDto {
  @IsOptional()
  @IsIn(PLAN_TIERS, { message: `El plan debe ser uno de: ${PLAN_TIERS.join(', ')}` })
  planTier?: PlanTier;

  /** Módulos a encender/apagar (los desconocidos o no booleanos se ignoran) */
  @IsOptional()
  @IsObject({ message: 'enabledFeatures debe ser un objeto { modulo: true|false }' })
  enabledFeatures?: Partial<FeatureMap>;
}
