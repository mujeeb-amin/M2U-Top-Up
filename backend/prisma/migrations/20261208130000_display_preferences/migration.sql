ALTER TABLE "SystemSettings"
    ADD COLUMN "defaultLanguage" TEXT NOT NULL DEFAULT 'en' CHECK ("defaultLanguage" IN ('en', 'ps-AF', 'fa-AF')),
    ADD COLUMN "timeZone" TEXT NOT NULL DEFAULT 'Asia/Kabul',
    ADD COLUMN "dateFormat" TEXT NOT NULL DEFAULT 'locale' CHECK ("dateFormat" IN ('locale', 'ymd', 'dmy', 'mdy')),
    ADD COLUMN "hourCycle" TEXT NOT NULL DEFAULT '24' CHECK ("hourCycle" IN ('12', '24')),
    ADD COLUMN "numberFormat" TEXT NOT NULL DEFAULT 'latin' CHECK ("numberFormat" IN ('latin', 'locale')),
    ADD COLUMN "displayCurrency" TEXT NOT NULL DEFAULT 'AFN' CHECK ("displayCurrency" IN ('AFN', 'USD')),
    ADD COLUMN "currencyDisplay" TEXT NOT NULL DEFAULT 'code' CHECK ("currencyDisplay" IN ('code', 'symbol')),
    ADD COLUMN "decimalFormat" TEXT NOT NULL DEFAULT 'fixed' CHECK ("decimalFormat" IN ('fixed', 'trim')),
    ADD COLUMN "thousandsSeparator" BOOLEAN NOT NULL DEFAULT true;
