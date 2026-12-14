-- AlterTable
ALTER TABLE "CareShift" ADD COLUMN     "needsTransport" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "provider" TEXT,
ADD COLUMN     "transportForId" TEXT;

-- CreateTable
CREATE TABLE "ShoppingItem" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "quantity" TEXT,
    "note" TEXT,
    "revision" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "addedById" TEXT NOT NULL,
    "purchaserId" TEXT,
    "boughtAt" TIMESTAMP(3),
    "boughtById" TEXT,
    "circleId" TEXT NOT NULL,

    CONSTRAINT "ShoppingItem_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ShoppingItem_circleId_boughtAt_idx" ON "ShoppingItem"("circleId", "boughtAt");

-- AddForeignKey
ALTER TABLE "CareShift" ADD CONSTRAINT "CareShift_transportForId_fkey" FOREIGN KEY ("transportForId") REFERENCES "CareShift"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShoppingItem" ADD CONSTRAINT "ShoppingItem_circleId_fkey" FOREIGN KEY ("circleId") REFERENCES "CareCircle"("id") ON DELETE CASCADE ON UPDATE CASCADE;
