CREATE TABLE "SaleReversalVerification" (
  "id" TEXT PRIMARY KEY,
  "saleId" TEXT NOT NULL UNIQUE REFERENCES "Sale"(id) ON DELETE RESTRICT,
  "approvalRequestId" TEXT NOT NULL UNIQUE REFERENCES "ApprovalRequest"(id) ON DELETE RESTRICT,
  "providerReference" TEXT NOT NULL,
  "evidenceReference" TEXT NOT NULL,
  "evidenceDigest" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "requesterId" TEXT NOT NULL REFERENCES "User"(id) ON DELETE RESTRICT,
  "verifierId" TEXT NOT NULL REFERENCES "User"(id) ON DELETE RESTRICT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SaleReversalVerification_independent" CHECK ("requesterId" <> "verifierId")
);
CREATE INDEX "SaleReversalVerification_createdAt_idx" ON "SaleReversalVerification"("createdAt");
CREATE TRIGGER "SaleReversalVerification_append_only" BEFORE UPDATE OR DELETE OR TRUNCATE ON "SaleReversalVerification"
FOR EACH STATEMENT EXECUTE FUNCTION prevent_financial_history_change();

