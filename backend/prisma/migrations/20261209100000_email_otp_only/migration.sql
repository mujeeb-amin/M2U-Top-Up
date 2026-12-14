-- Preserve old authenticator material as inert legacy data. It is never read
-- by the application after this migration; the next sign-in must verify email.
ALTER TABLE "User"
  RENAME COLUMN "totpSecret" TO "legacyTotpSecret";
ALTER TABLE "User"
  RENAME COLUMN "totpPendingSecret" TO "legacyTotpPendingSecret";
ALTER TABLE "User"
  RENAME COLUMN "totpPendingAt" TO "legacyTotpPendingAt";
ALTER TABLE "User"
  RENAME COLUMN "totpLastStep" TO "legacyTotpLastStep";
ALTER TABLE "User"
  RENAME COLUMN "totpRecoveryHashes" TO "legacyTotpRecoveryHashes";
ALTER TABLE "User"
  ADD COLUMN "emailVerifiedAt" TIMESTAMP(3);

UPDATE "User" SET "emailVerifiedAt" = NULL;
DELETE FROM "Session";
DELETE FROM "LoginChallenge";

ALTER TABLE "SystemSettings"
  RENAME COLUMN "requireAdminFactor" TO "requireAdminEmailOtp";
ALTER TABLE "SystemSettings"
  ADD COLUMN "requireEmailOtp" BOOLEAN NOT NULL DEFAULT false;
UPDATE "SystemSettings" SET "requireAdminEmailOtp" = true;

ALTER TABLE "LoginChallenge"
  ADD COLUMN "otpHmac" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "purpose" TEXT NOT NULL DEFAULT 'LOGIN',
  ADD COLUMN "sentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN "recipientEmail" TEXT;

COMMENT ON COLUMN "User"."emailVerifiedAt" IS 'Set only after a password-authenticated email OTP is verified.';
COMMENT ON COLUMN "User"."legacyTotpSecret" IS 'Retained for migration audit; not used for authentication.';
COMMENT ON COLUMN "LoginChallenge"."otpHmac" IS 'Keyed HMAC of a one-time email code; plaintext OTPs are never stored.';
