CREATE TABLE "ForeignExchange" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "reference" TEXT NOT NULL UNIQUE,
  "fromCurrency" TEXT NOT NULL,
  "toCurrency" TEXT NOT NULL,
  "fromAmount" BIGINT NOT NULL,
  "toAmount" BIGINT NOT NULL,
  "rateNumerator" BIGINT NOT NULL,
  "rateDenominator" BIGINT NOT NULL,
  "note" TEXT NOT NULL,
  "actorId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ForeignExchange_currency_check" CHECK ("fromCurrency" IN ('AFN','USD') AND "toCurrency" IN ('AFN','USD') AND "fromCurrency" <> "toCurrency"),
  CONSTRAINT "ForeignExchange_amount_check" CHECK ("fromAmount" > 0 AND "toAmount" > 0 AND "rateNumerator" > 0 AND "rateDenominator" > 0)
);
CREATE TRIGGER "ForeignExchange_append_only" BEFORE UPDATE OR DELETE OR TRUNCATE ON "ForeignExchange" FOR EACH STATEMENT EXECUTE FUNCTION prevent_financial_history_change();
