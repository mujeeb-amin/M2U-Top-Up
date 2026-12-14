# Secure Deployment Guide

This guide describes required production practices. No remote Vercel or Neon environment was accessed or changed during this review.

## 1. Prepare the release

Review this Email OTP implementation and its database migration in a staging environment before production. Apply the migration only through the normal restricted release process after a backup and a tested recovery plan.

Use a reviewed source revision and lockfile. Install with `npm.cmd ci`, validate/generate Prisma from the local CLI, then run lint, build, unit and isolated integration tests. Apply reviewed migrations only through a restricted release process after backup and a tested recovery plan.

## 2. Configure production secrets

Provide these through the hosting platform's secret manager, never a committed file or frontend variable:

- `NODE_ENV=production`.
- `DATABASE_URL`: PostgreSQL TLS connection string for the runtime role, with network access restricted to the application.
- `EMAIL_OTP_HMAC_KEY`: cryptographically random 32-byte key as exactly 64 hexadecimal characters. Keep it in the backend secret manager, rotate only with an explicit plan for outstanding challenges, and never expose it to frontend variables.
- `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM`: authenticated SMTP settings. Use port 465 with implicit TLS (`SMTP_SECURE=true`) or port 587 with STARTTLS required (`SMTP_SECURE=false`). Gmail requires an App Password with 2-Step Verification enabled; do not use the account's normal password. No real SMTP account is needed for local automated tests.
- `FRONTEND_ORIGIN`: optional exact HTTPS origin when browser UI uses a separate origin. The backend rejects non-HTTPS origins in production.
- `DATABASE_POOL_MAX`: set to a value consistent with the provider's connection budget when pool sizing is needed.
- `PUBLIC_REGISTRATION_ENABLED`: omit or set false unless registration is deliberately enabled. Production default is off.
- `REGISTRATION_REQUIRE_ADMIN_APPROVAL`: keep approval required when public registration is enabled.
- `BACKUP_DIR`, `PG_DUMP_PATH`, `PG_RESTORE_PATH`: configure only if the deployment uses the supported backup/restore flow and paths are private and controlled.

Do not set `DEMO_MODE=true` for a customer environment. Do not expose server secrets through `VITE_*` variables.

## 3. Administrator bootstrap

Use `node backend/scripts/admin-provisioning.mjs --provision <email> <name> --confirm-target <database-name>` from a controlled administrative host. It permits one first administrator, generates a random temporary password, disables public registration, and prints the credential once. Deliver it through an approved channel and rotate it after sign-in. The administrator's email address must be reachable: password verification sends an OTP, and no authenticated session or business API access exists until the six-digit code is verified. Existing TOTP records are retained as inert legacy values; the migration revokes all existing sessions and requires email ownership proof on the next sign-in. There is no TOTP or recovery-code bypass. Offline `--recover <email>` rotates the password, revokes sessions, and forces the mailbox verification flow again.

Email OTP codes expire after five minutes, are single-use, allow at most five attempts per challenge, and have a 60-second resend cooldown. Account and IP rate limits persist in the database. Email OTP inherits the security of the user's email account and delivery provider; mailbox compromise, phishing and SMTP outages remain risks. Production must have tested SMTP deliverability and a monitored mailbox recovery process.

## 4. Network and HTTP

Terminate HTTPS at a trusted edge, redirect or reject plain HTTP, and enable HSTS on the public HTTPS site. Keep the database private. Set `FRONTEND_ORIGIN` to the exact browser origin; check the deployed CSP, especially if API calls or assets use a separate host. Trust proxy headers only when requests are guaranteed to pass through the trusted hosting proxy.

The app configures response security headers, a 64 KiB standard JSON limit, and explicit Node HTTP timeouts. Keep edge/proxy limits at least as restrictive and verify behavior in the actual host.

## 5. Runtime and migrations

Run the application with a runtime database role that cannot create/alter schemas, roles or databases. Run reviewed migrations through a separate short-lived migration identity. The repository's local tests do not prove production role separation; verify grants and provider network policy before release. Limit pool size so combined instances remain inside provider limits.

## 6. Validation and rollback

Before rollout, check `PRODUCTION_SECURITY_CHECKLIST.md`. Take an authorized private backup, confirm its integrity, and rehearse restoring it into a new isolated database. Keep rollback artifacts and migration compatibility steps. Never point QA or restore harnesses at production/Neon; the checked-in QA harnesses intentionally require loopback database URLs and generate unique temporary database names.

## 7. Response to compromise

Isolate the affected application and database network path, preserve audit and hosting logs, revoke user sessions and exposed credentials, rotate affected provider/database/API secrets, assess financial postings and restore from a verified clean backup if needed. Follow `BACKUP_AND_RECOVERY_GUIDE.md` and record the incident owner, scope, decisions and customer notification obligations.
