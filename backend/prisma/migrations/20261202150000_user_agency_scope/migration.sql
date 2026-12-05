ALTER TABLE "User" ADD COLUMN "agencyId" TEXT;
CREATE INDEX "User_agencyId_idx" ON "User"("agencyId");
ALTER TABLE "User" ADD CONSTRAINT "User_agencyId_fkey" FOREIGN KEY ("agencyId") REFERENCES "Agency"("id") ON DELETE SET NULL ON UPDATE CASCADE;
