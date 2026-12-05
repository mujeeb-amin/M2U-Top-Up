CREATE TABLE "ApprovalPolicy" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "enabled" BOOLEAN NOT NULL DEFAULT false,
  "threshold" BIGINT,
  "approverRoles" TEXT[] NOT NULL DEFAULT ARRAY['ADMIN','MANAGER']::TEXT[],
  "updatedById" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL
);
CREATE TABLE "ApprovalRequest" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "kind" TEXT NOT NULL,
  "reference" TEXT NOT NULL UNIQUE,
  "payload" JSONB NOT NULL,
  "amount" BIGINT NOT NULL,
  "currency" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "approverRoles" TEXT[] NOT NULL,
  "requesterId" TEXT NOT NULL,
  "approverId" TEXT,
  "reason" TEXT NOT NULL DEFAULT '',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "decidedAt" TIMESTAMP(3),
  CONSTRAINT "ApprovalRequest_amount_check" CHECK ("amount" > 0),
  CONSTRAINT "ApprovalRequest_status_check" CHECK ("status" IN ('PENDING','APPROVED','REJECTED'))
);
CREATE INDEX "ApprovalRequest_status_createdAt_idx" ON "ApprovalRequest"("status", "createdAt");
CREATE TABLE "ApprovalEvent" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "requestId" TEXT NOT NULL REFERENCES "ApprovalRequest"("id") ON DELETE RESTRICT,
  "actorId" TEXT NOT NULL,
  "action" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "ApprovalEvent_requestId_createdAt_idx" ON "ApprovalEvent"("requestId", "createdAt");
CREATE TRIGGER "ApprovalEvent_append_only" BEFORE UPDATE OR DELETE OR TRUNCATE ON "ApprovalEvent" FOR EACH STATEMENT EXECUTE FUNCTION prevent_financial_history_change();
