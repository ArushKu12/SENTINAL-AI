/*
  Warnings:

  - A unique constraint covering the columns `[dedupKey]` on the table `Alert` will be added. If there are existing duplicate values, this will fail.
  - Added the required column `dedupKey` to the `Alert` table without a default value. This is not possible if the table is not empty.
  - Added the required column `startsAt` to the `Alert` table without a default value. This is not possible if the table is not empty.

*/
-- CreateEnum
CREATE TYPE "AlertStatus" AS ENUM ('FIRING', 'RESOLVED');

-- AlterTable
ALTER TABLE "Alert" ADD COLUMN     "dedupKey" TEXT NOT NULL,
ADD COLUMN     "endsAt" TIMESTAMP(3),
ADD COLUMN     "lastReceivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "receivedCount" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "startsAt" TIMESTAMP(3) NOT NULL,
ADD COLUMN     "status" "AlertStatus" NOT NULL DEFAULT 'FIRING';

-- AlterTable
ALTER TABLE "Incident" ADD COLUMN     "groupingKey" TEXT NOT NULL DEFAULT 'manual';

-- CreateIndex
CREATE UNIQUE INDEX "Alert_dedupKey_key" ON "Alert"("dedupKey");

-- CreateIndex
CREATE INDEX "Alert_incidentId_idx" ON "Alert"("incidentId");

-- CreateIndex
CREATE INDEX "Incident_groupingKey_status_idx" ON "Incident"("groupingKey", "status");
