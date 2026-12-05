CREATE TABLE "PaymentAllocation" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "reference" TEXT NOT NULL UNIQUE,
  "invoiceType" TEXT NOT NULL,
  "invoiceId" TEXT NOT NULL,
  "partyId" TEXT NOT NULL,
  "method" TEXT NOT NULL,
  "sourceAdvanceId" TEXT,
  "amount" BIGINT NOT NULL,
  "actorId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PaymentAllocation_amount_check" CHECK ("amount" > 0),
  CONSTRAINT "PaymentAllocation_invoice_check" CHECK ("invoiceType" IN ('SALE','PURCHASE')),
  CONSTRAINT "PaymentAllocation_method_check" CHECK ("method" IN ('CASH','ADVANCE')),
  CONSTRAINT "PaymentAllocation_source_check" CHECK (("method" = 'CASH' AND "sourceAdvanceId" IS NULL) OR ("method" = 'ADVANCE' AND "sourceAdvanceId" IS NOT NULL))
);
CREATE INDEX "PaymentAllocation_invoiceType_invoiceId_idx" ON "PaymentAllocation"("invoiceType", "invoiceId");
CREATE INDEX "PaymentAllocation_sourceAdvanceId_idx" ON "PaymentAllocation"("sourceAdvanceId");
CREATE INDEX "PaymentAllocation_partyId_createdAt_idx" ON "PaymentAllocation"("partyId", "createdAt");
CREATE TRIGGER "PaymentAllocation_append_only" BEFORE UPDATE OR DELETE OR TRUNCATE ON "PaymentAllocation" FOR EACH STATEMENT EXECUTE FUNCTION prevent_financial_history_change();
