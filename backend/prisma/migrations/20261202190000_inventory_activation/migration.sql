ALTER TABLE "Stock" ADD COLUMN "active" BOOLEAN NOT NULL DEFAULT true;
CREATE INDEX "Stock_branchId_idx" ON "Stock"("branchId");
CREATE INDEX "Stock_agencyId_idx" ON "Stock"("agencyId");
CREATE INDEX "Stock_simId_idx" ON "Stock"("simId");
