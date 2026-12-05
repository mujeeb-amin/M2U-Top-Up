CREATE OR REPLACE FUNCTION prevent_closed_period_change() RETURNS trigger LANGUAGE plpgsql AS $body$
BEGIN
  IF (TG_OP <> 'INSERT' AND EXISTS (SELECT 1 FROM "AccountingPeriod" p WHERE OLD."createdAt" >= p."startsAt" AND OLD."createdAt" < p."endsAt"))
     OR (TG_OP <> 'DELETE' AND EXISTS (SELECT 1 FROM "AccountingPeriod" p WHERE NEW."createdAt" >= p."startsAt" AND NEW."createdAt" < p."endsAt")) THEN
    RAISE EXCEPTION 'Accounting period is closed' USING ERRCODE = '55000';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$body$;

CREATE FUNCTION prevent_closed_journal_line_insert() RETURNS trigger LANGUAGE plpgsql AS $body$
BEGIN
  IF EXISTS (SELECT 1 FROM "Journal" j JOIN "AccountingPeriod" p ON j."createdAt" >= p."startsAt" AND j."createdAt" < p."endsAt" WHERE j.id = NEW."journalId") THEN
    RAISE EXCEPTION 'Accounting period is closed' USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END;
$body$;
CREATE TRIGGER "JournalLine_closed_period" BEFORE INSERT ON "JournalLine" FOR EACH ROW EXECUTE FUNCTION prevent_closed_journal_line_insert();
