-- Reservas con pre-pedido por puesto y adelanto, y encuesta de satisfacción por domiciliario (aditiva)
-- AlterTable
ALTER TABLE "Restaurant" ADD COLUMN     "reservationDepositPercent" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "satisfactionSurveyEnabled" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "DeliveryDriver" ADD COLUMN     "surveyEnabled" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "Reservation" ADD COLUMN     "depositAmount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "depositStatus" TEXT NOT NULL DEFAULT 'NOT_REQUIRED',
ADD COLUMN     "preOrderItems" JSONB,
ADD COLUMN     "preOrderSubtotal" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "OrderFeedback" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "restaurantId" TEXT NOT NULL,
    "driverId" TEXT,
    "token" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'AWAITING_DRIVER',
    "rating" INTEGER,
    "comment" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "OrderFeedback_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "OrderFeedback_orderId_key" ON "OrderFeedback"("orderId");

-- CreateIndex
CREATE UNIQUE INDEX "OrderFeedback_token_key" ON "OrderFeedback"("token");

-- CreateIndex
CREATE INDEX "OrderFeedback_restaurantId_status_idx" ON "OrderFeedback"("restaurantId", "status");

-- CreateIndex
CREATE INDEX "OrderFeedback_driverId_status_idx" ON "OrderFeedback"("driverId", "status");

-- AddForeignKey
ALTER TABLE "OrderFeedback" ADD CONSTRAINT "OrderFeedback_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderFeedback" ADD CONSTRAINT "OrderFeedback_restaurantId_fkey" FOREIGN KEY ("restaurantId") REFERENCES "Restaurant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderFeedback" ADD CONSTRAINT "OrderFeedback_driverId_fkey" FOREIGN KEY ("driverId") REFERENCES "DeliveryDriver"("id") ON DELETE SET NULL ON UPDATE CASCADE;

