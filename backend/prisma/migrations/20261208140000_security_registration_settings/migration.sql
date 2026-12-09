ALTER TABLE "SystemSettings"
    ADD COLUMN "passwordMinLength" INTEGER NOT NULL DEFAULT 12 CHECK ("passwordMinLength" BETWEEN 12 AND 64),
    ADD COLUMN "sessionTimeoutMinutes" INTEGER NOT NULL DEFAULT 480 CHECK ("sessionTimeoutMinutes" BETWEEN 15 AND 480),
    ADD COLUMN "loginAttemptLimit" INTEGER NOT NULL DEFAULT 10 CHECK ("loginAttemptLimit" BETWEEN 3 AND 10),
    ADD COLUMN "requireAdminFactor" BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN "publicRegistrationEnabled" BOOLEAN NOT NULL DEFAULT true,
    ADD COLUMN "registrationRequiresApproval" BOOLEAN;
