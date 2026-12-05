ALTER TABLE "User" ADD COLUMN "employeeId" TEXT;
ALTER TABLE "User" ADD CONSTRAINT "User_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "User_employeeId_idx" ON "User"("employeeId");
CREATE TABLE "CommissionPolicy" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "enabled" BOOLEAN NOT NULL DEFAULT false,
  "basis" TEXT,
  "rounding" TEXT,
  "updatedById" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL
);
CREATE TABLE "CommissionContract" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "targetType" TEXT NOT NULL,
  "targetId" TEXT NOT NULL,
  "rateBps" INTEGER NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'DRAFT',
  "createdById" TEXT NOT NULL,
  "approvedById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "approvedAt" TIMESTAMP(3),
  CONSTRAINT "CommissionContract_rate_check" CHECK ("rateBps" BETWEEN 0 AND 10000),
  CONSTRAINT "CommissionContract_status_check" CHECK ("status" IN ('DRAFT','APPROVED','INACTIVE'))
);
CREATE INDEX "CommissionContract_targetType_targetId_status_idx" ON "CommissionContract"("targetType", "targetId", "status");
CREATE UNIQUE INDEX "CommissionContract_one_approved_per_target" ON "CommissionContract"("targetType", "targetId") WHERE "status" = 'APPROVED';
CREATE TABLE "CommissionAccrual" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "saleId" TEXT NOT NULL REFERENCES "Sale"("id") ON DELETE RESTRICT,
  "contractId" TEXT NOT NULL REFERENCES "CommissionContract"("id") ON DELETE RESTRICT,
  "targetType" TEXT NOT NULL,
  "targetId" TEXT NOT NULL,
  "basis" TEXT NOT NULL,
  "rounding" TEXT NOT NULL,
  "base" BIGINT NOT NULL,
  "rateBps" INTEGER NOT NULL,
  "amount" BIGINT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CommissionAccrual_amount_check" CHECK ("base" >= 0 AND "amount" >= 0),
  CONSTRAINT "CommissionAccrual_saleId_contractId_key" UNIQUE ("saleId", "contractId")
);
CREATE INDEX "CommissionAccrual_targetType_targetId_idx" ON "CommissionAccrual"("targetType", "targetId");
CREATE TRIGGER "CommissionAccrual_append_only" BEFORE UPDATE OR DELETE OR TRUNCATE ON "CommissionAccrual" FOR EACH STATEMENT EXECUTE FUNCTION prevent_financial_history_change();
