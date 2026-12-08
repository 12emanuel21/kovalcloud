/*
  Warnings:

  - A unique constraint covering the columns `[paymentReference]` on the table `Order` will be added. If there are existing duplicate values, this will fail.

*/
-- AlterTable
ALTER TABLE "Order" ADD COLUMN     "paymentMethod" TEXT,
ADD COLUMN     "paymentReference" TEXT,
ADD COLUMN     "paymentStatus" TEXT NOT NULL DEFAULT 'PENDING';

-- AlterTable
ALTER TABLE "Restaurant" ADD COLUMN     "isWompiEnabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "wompiEventSecret" TEXT,
ADD COLUMN     "wompiIntegritySecret" TEXT,
ADD COLUMN     "wompiPrivateKey" TEXT,
ADD COLUMN     "wompiPublicKey" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "Order_paymentReference_key" ON "Order"("paymentReference");
