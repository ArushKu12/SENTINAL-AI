-- DropIndex
DROP INDEX "Alert_fingerprint_idx";

-- CreateIndex
CREATE INDEX "Alert_fingerprint_idx" ON "Alert"("fingerprint");
