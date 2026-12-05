CREATE FUNCTION prevent_financial_history_change() RETURNS trigger
LANGUAGE plpgsql AS $body$
BEGIN
  RAISE EXCEPTION 'Financial and audit history is append only' USING ERRCODE = '55000';
END;
$body$;

CREATE TRIGGER journal_append_only
  BEFORE UPDATE OR DELETE OR TRUNCATE ON "Journal"
  FOR EACH STATEMENT EXECUTE FUNCTION prevent_financial_history_change();

CREATE TRIGGER journal_lines_append_only
  BEFORE UPDATE OR DELETE OR TRUNCATE ON "JournalLine"
  FOR EACH STATEMENT EXECUTE FUNCTION prevent_financial_history_change();

CREATE TRIGGER audit_append_only
  BEFORE UPDATE OR DELETE OR TRUNCATE ON "AuditLog"
  FOR EACH STATEMENT EXECUTE FUNCTION prevent_financial_history_change();

ALTER TABLE "Stock"
  ADD CONSTRAINT "Stock_nonnegative_totals"
  CHECK (available >= 0 AND reserved >= 0 AND value >= 0) NOT VALID;
