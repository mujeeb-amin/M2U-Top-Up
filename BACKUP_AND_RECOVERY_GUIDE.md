# Backup and Recovery Guide

Backups contain financial and personal data. Store them in private, encrypted storage with access limited to authorized administrators. Do not place dumps in the public frontend directory, source repository or QA artifacts.

## Backup operations

1. Use the application's authorized backup operation or an approved PostgreSQL backup process with a dedicated backup identity.
2. Protect backup encryption keys separately from the backup object and restrict download permissions.
3. Record the backup timestamp, database/schema version, encryption/key version and verification result without recording credentials.
4. Apply a documented retention schedule and securely expire copies when retention ends.
5. Monitor backup failures and ensure audit events are retained.

## Restore drill

1. Obtain an authorized backup and verify its checksum/signature and decryption access.
2. Restore only into a new isolated PostgreSQL database with network access restricted to the recovery operator.
3. Verify migrations/schema compatibility, core row counts, financial journal balance, inventory totals, customer/supplier balances and audit history using read-only checks.
4. Validate application startup against the restored isolated database and confirm authentication/authorization behavior.
5. Record the restore duration, issues and recovery point. Destroy the isolated database only after connections close and the generated name is verified.

Never restore over a customer or main database during a drill. Production recovery requires the customer's separately approved incident procedure and explicit change authorization.

## Key and credential recovery

Keep `EMAIL_OTP_HMAC_KEY` and SMTP credentials in the backend secret manager. The HMAC key protects stored OTP verifiers; rotating it invalidates outstanding challenges. For Email OTP delivery outages, repair or rotate SMTP credentials, verify TLS delivery, and allow users to request a fresh code. Never record codes, keys or passwords in tickets or this guide. Existing authenticator material is preserved only as inert legacy data and is not used for login.
