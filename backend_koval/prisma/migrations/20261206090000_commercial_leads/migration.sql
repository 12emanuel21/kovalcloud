-- Interesados de la landing comercial (kobepos.com): prospectos de venta, sin relación con restaurantes.
-- Aditiva: solo crea la tabla CommercialLead y sus índices.

-- CreateTable
CREATE TABLE "CommercialLead" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "restaurantName" TEXT NOT NULL,
    "city" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "dailyOrdersRange" TEXT,
    "planInterest" TEXT,
    "message" TEXT,
    "source" TEXT NOT NULL DEFAULT 'landing',
    "status" TEXT NOT NULL DEFAULT 'NEW',
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CommercialLead_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CommercialLead_status_createdAt_idx" ON "CommercialLead"("status", "createdAt");

-- CreateIndex
CREATE INDEX "CommercialLead_createdAt_idx" ON "CommercialLead"("createdAt");

