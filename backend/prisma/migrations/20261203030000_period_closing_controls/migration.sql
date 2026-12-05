CREATE TABLE "AccountingPeriodPlan" (
  "id" TEXT PRIMARY KEY,
  "startsAt" TIMESTAMP(3) NOT NULL,
  "endsAt" TIMESTAMP(3) NOT NULL,
  "reason" TEXT NOT NULL,
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "closeRequestedById" TEXT,
  "closeReason" TEXT,
  "closeRequestedAt" TIMESTAMP(3),
  "closedPeriodId" TEXT UNIQUE,
  CONSTRAINT "AccountingPeriodPlan_dates" CHECK ("startsAt" < "endsAt"),
  UNIQUE ("startsAt", "endsAt")
);

CREATE TRIGGER "Movement_closed_period" BEFORE INSERT OR UPDATE OR DELETE ON "Movement"
FOR EACH ROW EXECUTE FUNCTION prevent_closed_period_change();
CREATE TRIGGER "PaymentAllocation_closed_period" BEFORE INSERT OR UPDATE OR DELETE ON "PaymentAllocation"
FOR EACH ROW EXECUTE FUNCTION prevent_closed_period_change();
CREATE TRIGGER "ForeignExchange_closed_period" BEFORE INSERT OR UPDATE OR DELETE ON "ForeignExchange"
FOR EACH ROW EXECUTE FUNCTION prevent_closed_period_change();
CREATE TRIGGER "ApprovalRequest_closed_period" BEFORE INSERT ON "ApprovalRequest"
FOR EACH ROW EXECUTE FUNCTION prevent_closed_period_change();

CREATE FUNCTION protect_period_plan() RETURNS trigger LANGUAGE plpgsql AS $body$
BEGIN
  IF TG_OP = 'DELETE' OR OLD."closedPeriodId" IS NOT NULL THEN
    RAISE EXCEPTION 'Period plan history is protected' USING ERRCODE = '55000';
  END IF;
  IF NEW."startsAt" <> OLD."startsAt" OR NEW."endsAt" <> OLD."endsAt" OR NEW."createdById" <> OLD."createdById" OR NEW."reason" <> OLD."reason" THEN
    RAISE EXCEPTION 'Period plan definition is immutable' USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END;
$body$;
CREATE TRIGGER "AccountingPeriodPlan_protected" BEFORE UPDATE OR DELETE ON "AccountingPeriodPlan"
FOR EACH ROW EXECUTE FUNCTION protect_period_plan();
