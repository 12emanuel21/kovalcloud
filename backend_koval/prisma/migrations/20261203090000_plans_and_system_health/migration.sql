-- Centro de Mando: nivel de plan y módulos por restaurante + eventos de salud del sistema (aditiva).
-- Todos los restaurantes actuales quedan en PRO con enabledFeatures = NULL, es decir, todos los módulos
-- del nivel PRO activos (no se oculta nada existente).
-- AlterTable
ALTER TABLE "Restaurant" ADD COLUMN     "enabledFeatures" JSONB,
ADD COLUMN     "planTier" TEXT NOT NULL DEFAULT 'PRO';

-- CreateTable
CREATE TABLE "SystemHealthEvent" (
    "id" TEXT NOT NULL,
    "restaurantId" TEXT,
    "service" TEXT NOT NULL,
    "severity" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "occurrences" INTEGER NOT NULL DEFAULT 1,
    "resolvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SystemHealthEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SystemHealthEvent_service_resolvedAt_idx" ON "SystemHealthEvent"("service", "resolvedAt");

-- CreateIndex
CREATE INDEX "SystemHealthEvent_restaurantId_resolvedAt_idx" ON "SystemHealthEvent"("restaurantId", "resolvedAt");

-- AddForeignKey
ALTER TABLE "SystemHealthEvent" ADD CONSTRAINT "SystemHealthEvent_restaurantId_fkey" FOREIGN KEY ("restaurantId") REFERENCES "Restaurant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
