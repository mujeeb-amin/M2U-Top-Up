ALTER TABLE "User" ADD COLUMN "active" BOOLEAN NOT NULL DEFAULT true;
CREATE INDEX "User_branchId_idx" ON "User"("branchId");
