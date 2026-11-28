-- AlterTable
ALTER TABLE "Restaurant" ADD COLUMN     "recommendationMode" TEXT NOT NULL DEFAULT 'AUTO';

-- AlterTable
ALTER TABLE "MenuItem" ADD COLUMN     "compareAtPrice" DOUBLE PRECISION,
ADD COLUMN     "isRecommended" BOOLEAN NOT NULL DEFAULT false;

