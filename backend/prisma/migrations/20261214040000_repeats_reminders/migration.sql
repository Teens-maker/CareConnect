-- AlterTable
ALTER TABLE "CareCircle" ADD COLUMN     "timezone" TEXT NOT NULL DEFAULT 'Africa/Johannesburg';

-- AlterTable
ALTER TABLE "CareShift" ADD COLUMN     "acknowledgedAt" TIMESTAMP(3),
ADD COLUMN     "cancelReason" TEXT,
ADD COLUMN     "cancelledAt" TIMESTAMP(3),
ADD COLUMN     "outcome" TEXT,
ADD COLUMN     "overdueAt" TIMESTAMP(3),
ADD COLUMN     "remindedAt" TIMESTAMP(3),
ADD COLUMN     "respondBy" TIMESTAMP(3),
ADD COLUMN     "result" TEXT,
ADD COLUMN     "seriesId" TEXT,
ADD COLUMN     "seriesKey" TEXT,
ADD COLUMN     "source" TEXT;

-- CreateTable
CREATE TABLE "TaskSeries" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "notes" TEXT,
    "location" TEXT,
    "source" TEXT,
    "frequency" TEXT NOT NULL,
    "weekdays" INTEGER[],
    "timeOfDay" TEXT NOT NULL,
    "startDate" TEXT NOT NULL,
    "endDate" TEXT,
    "generatedUntil" TEXT,
    "assigneeId" TEXT,
    "ownership" TEXT NOT NULL DEFAULT 'UNASSIGNED',
    "createdById" TEXT NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "circleId" TEXT NOT NULL,

    CONSTRAINT "TaskSeries_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "TaskSeries_circleId_idx" ON "TaskSeries"("circleId");

-- CreateIndex
CREATE INDEX "CareShift_status_scheduledAt_idx" ON "CareShift"("status", "scheduledAt");

-- CreateIndex
CREATE UNIQUE INDEX "CareShift_seriesId_seriesKey_key" ON "CareShift"("seriesId", "seriesKey");

-- AddForeignKey
ALTER TABLE "CareShift" ADD CONSTRAINT "CareShift_seriesId_fkey" FOREIGN KEY ("seriesId") REFERENCES "TaskSeries"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaskSeries" ADD CONSTRAINT "TaskSeries_circleId_fkey" FOREIGN KEY ("circleId") REFERENCES "CareCircle"("id") ON DELETE CASCADE ON UPDATE CASCADE;
