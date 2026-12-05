CREATE TABLE "AccountingPeriod" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "startsAt" TIMESTAMP(3) NOT NULL,
  "endsAt" TIMESTAMP(3) NOT NULL,
  "closedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "closedById" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "snapshot" JSONB NOT NULL,
  CONSTRAINT "AccountingPeriod_dates" CHECK ("startsAt" < "endsAt"),
  CONSTRAINT "AccountingPeriod_unique" UNIQUE ("startsAt", "endsAt")
);
CREATE TRIGGER "AccountingPeriod_append_only" BEFORE UPDATE OR DELETE OR TRUNCATE ON "AccountingPeriod" FOR EACH STATEMENT EXECUTE FUNCTION prevent_financial_history_change();

CREATE FUNCTION prevent_closed_period_change() RETURNS trigger LANGUAGE plpgsql AS $body$
DECLARE date_to_check timestamp;
BEGIN
  IF TG_OP = 'INSERT' THEN date_to_check := NEW."createdAt";
  ELSE date_to_check := OLD."createdAt"; END IF;
  IF EXISTS (SELECT 1 FROM "AccountingPeriod" p WHERE date_to_check >= p."startsAt" AND date_to_check < p."endsAt") THEN
    RAISE EXCEPTION 'Accounting period is closed' USING ERRCODE = '55000';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$body$;
CREATE TRIGGER "Journal_closed_period" BEFORE INSERT ON "Journal" FOR EACH ROW EXECUTE FUNCTION prevent_closed_period_change();
CREATE TRIGGER "Purchase_closed_period" BEFORE INSERT OR UPDATE OR DELETE ON "Purchase" FOR EACH ROW EXECUTE FUNCTION prevent_closed_period_change();
CREATE TRIGGER "Transfer_closed_period" BEFORE INSERT OR UPDATE OR DELETE ON "Transfer" FOR EACH ROW EXECUTE FUNCTION prevent_closed_period_change();
CREATE TRIGGER "Sale_closed_period" BEFORE INSERT OR UPDATE OR DELETE ON "Sale" FOR EACH ROW EXECUTE FUNCTION prevent_closed_period_change();
CREATE TRIGGER "FinanceOperation_closed_period" BEFORE INSERT OR UPDATE OR DELETE ON "FinanceOperation" FOR EACH ROW EXECUTE FUNCTION prevent_closed_period_change();
