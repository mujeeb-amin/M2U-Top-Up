ALTER TABLE "Journal" ADD COLUMN "branchId" TEXT, ADD COLUMN "agencyId" TEXT;
ALTER TABLE "Journal" ADD CONSTRAINT "Journal_branch_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"(id) ON DELETE RESTRICT;
ALTER TABLE "Journal" ADD CONSTRAINT "Journal_agency_fkey" FOREIGN KEY ("agencyId") REFERENCES "Agency"(id) ON DELETE RESTRICT;
ALTER TABLE "Journal" ADD CONSTRAINT "Journal_agency_requires_branch" CHECK ("agencyId" IS NULL OR "branchId" IS NOT NULL);
CREATE INDEX "Journal_branchId_createdAt_idx" ON "Journal" ("branchId", "createdAt");
CREATE INDEX "Journal_agencyId_createdAt_idx" ON "Journal" ("agencyId", "createdAt");
