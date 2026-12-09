CREATE TABLE "SystemSettings" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "systemName" TEXT NOT NULL DEFAULT 'M2U & Top-Up',
    "companyName" TEXT NOT NULL DEFAULT 'Afghan Power',
    "email" TEXT NOT NULL DEFAULT '',
    "phone" TEXT NOT NULL DEFAULT '',
    "address" TEXT NOT NULL DEFAULT '',
    "website" TEXT NOT NULL DEFAULT '',
    "logo" BYTEA,
    "logoMime" TEXT,
    CONSTRAINT "SystemSettings_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "SystemSettings_singleton" CHECK ("id" = 1),
    CONSTRAINT "SystemSettings_logo" CHECK (
        ("logo" IS NULL AND "logoMime" IS NULL) OR
        ("logo" IS NOT NULL AND "logoMime" IS NOT NULL AND
         "logoMime" IN ('image/png', 'image/jpeg', 'image/webp') AND
         octet_length("logo") BETWEEN 1 AND 2097152)
    )
);
