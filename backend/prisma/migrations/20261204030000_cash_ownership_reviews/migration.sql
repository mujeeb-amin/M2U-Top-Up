CREATE TABLE "JournalCashOwnershipReview" (
  "id" TEXT PRIMARY KEY,
  "journalId" TEXT NOT NULL UNIQUE REFERENCES "Journal"(id) ON DELETE RESTRICT,
  "classification" TEXT NOT NULL,
  "branchId" TEXT REFERENCES "Branch"(id) ON DELETE RESTRICT,
  "agencyId" TEXT REFERENCES "Agency"(id) ON DELETE RESTRICT,
  "evidenceReference" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "requesterId" TEXT NOT NULL REFERENCES "User"(id) ON DELETE RESTRICT,
  "approverId" TEXT NOT NULL REFERENCES "User"(id) ON DELETE RESTRICT,
  "approvalRequestId" TEXT NOT NULL UNIQUE REFERENCES "ApprovalRequest"(id) ON DELETE RESTRICT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "JournalCashOwnershipReview_classification" CHECK (
    ("classification" = 'COMPANY' AND "branchId" IS NULL AND "agencyId" IS NULL) OR
    ("classification" = 'BRANCH' AND "branchId" IS NOT NULL AND "agencyId" IS NULL) OR
    ("classification" = 'AGENCY' AND "branchId" IS NOT NULL AND "agencyId" IS NOT NULL)
  ),
  CONSTRAINT "JournalCashOwnershipReview_independent" CHECK ("requesterId" <> "approverId")
);
CREATE TRIGGER "JournalCashOwnershipReview_append_only" BEFORE UPDATE OR DELETE OR TRUNCATE ON "JournalCashOwnershipReview"
FOR EACH STATEMENT EXECUTE FUNCTION prevent_financial_history_change();
