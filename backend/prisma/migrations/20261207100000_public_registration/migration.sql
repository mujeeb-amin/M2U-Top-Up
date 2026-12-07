ALTER TABLE "User"
  ADD COLUMN "phone" TEXT,
  ADD COLUMN "registrationStatus" TEXT NOT NULL DEFAULT 'APPROVED';

ALTER TABLE "User"
  ADD CONSTRAINT "User_registrationStatus_check"
  CHECK ("registrationStatus" IN ('PENDING', 'APPROVED', 'REJECTED'));