import { Global, Module } from '@nestjs/common';
import { SystemHealthService } from './system-health.service';

/** Global: Gemini, Meta y el canal interno de Baileys reportan fallas al Radar sin importar el módulo */
@Global()
@Module({
  providers: [SystemHealthService],
  exports: [SystemHealthService],
})
export class HealthModule {}
