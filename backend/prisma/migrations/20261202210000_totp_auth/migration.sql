ALTER TABLE "User"
  ADD COLUMN "totpSecret" TEXT,
  ADD COLUMN "totpPendingSecret" TEXT,
  ADD COLUMN "totpPendingAt" TIMESTAMP(3),
  ADD COLUMN "totpLastStep" BIGINT NOT NULL DEFAULT -1,
  ADD COLUMN "totpRecoveryHashes" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
