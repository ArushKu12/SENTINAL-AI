-- CreateEnum
CREATE TYPE "InvestigationStatus" AS ENUM ('QUEUED', 'RUNNING', 'COMPLETED', 'FAILED');

-- CreateEnum
CREATE TYPE "InvestigationTrigger" AS ENUM ('AUTO', 'MANUAL');

-- CreateTable
CREATE TABLE "Investigation" (
    "id" TEXT NOT NULL,
    "incidentId" TEXT NOT NULL,
    "status" "InvestigationStatus" NOT NULL DEFAULT 'QUEUED',
    "trigger" "InvestigationTrigger" NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "rcaStatus" TEXT,
    "rootCause" TEXT,
    "category" TEXT,
    "confidence" DOUBLE PRECISION,
    "report" JSONB,
    "evidence" JSONB,
    "validation" JSONB,
    "stats" JSONB,
    "error" TEXT,
    "queuedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "startedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Investigation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Investigation_incidentId_createdAt_idx" ON "Investigation"("incidentId", "createdAt");

-- CreateIndex
CREATE INDEX "Investigation_status_idx" ON "Investigation"("status");

-- AddForeignKey
ALTER TABLE "Investigation" ADD CONSTRAINT "Investigation_incidentId_fkey" FOREIGN KEY ("incidentId") REFERENCES "Incident"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
