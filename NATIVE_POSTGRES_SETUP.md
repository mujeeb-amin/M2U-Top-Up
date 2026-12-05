# Native PostgreSQL 18 setup

Set `DATABASE_URL` in the root `.env` for the existing PostgreSQL 18 database. Preserve the active database and migrations. Run `npm.cmd run build`, then start the app with `npm.cmd run dev`.

The API uses PostgreSQL through Prisma 7.10.1. Language and theme preferences use LocalStorage. The IndexedDB draft helper stores non-sensitive draft content. API responses use `Cache-Control: no-store`. Configure long-lived browser caching for fingerprinted production assets in the hosting layer. The native backup script is `scripts/backup.ps1`.
# Safe database deployment (migrations 16 → 21)

This release contains five migrations beyond the previously deployed 16-migration schema: period closing controls (17), organizational journal attribution (18), append-only legacy scope assignments (19), reviewed cash ownership (20), and append-only sale-reversal evidence review (21). `prisma migrate deploy` does not reset or seed data. Migrations 18–21 add nullable/append-only records and do not guess historical branch, agency, cash owner, provider confirmation, opening balance, or fiscal-year assignment.

## Required preflight

1. Schedule a maintenance window and stop API writers. Confirm the database name and host from a protected environment, and compare `_prisma_migrations` with the release's 21 migration directories. Do not target a database by editing a shared `.env` in a running service.
2. Create a fresh PostgreSQL custom-format backup using the approved `scripts/backup.ps1` process. Store it outside the source tree with restricted access. Restore it to a separate database and compare table counts, hashes, and triggers. Record the backup file SHA-256 and restore result.
3. Confirm the backup restores, administrator access works, and existing migration history ends at the expected 16 applied migrations. If migration state differs, stop for review; do not resolve migration rows manually.
4. Verify `FRONTEND_ORIGIN` is HTTPS and `TOTP_ENCRYPTION_KEY` is a private 32-byte hex value. The application refuses production startup without these. Keep `.env` and backup files out of the source archive.

## Apply and verify

Only after the database owner explicitly authorizes this target, point the migration runner at the verified database and run `npm.cmd run db:migrate:deploy --workspace backend`. Stop immediately on any migration error. Do not run `migrate reset`, seed, or hand-edit migration history. Verify all 21 rows in `_prisma_migrations` have `finished_at` set and no migration is rolled back; check PostgreSQL integrity and API health. Re-enable writers, monitor error rates, then verify login including configured TOTP. Keep the backup until business owners reconcile legacy journals, transfers, cash ownership, and unsupported cross-scope advances.

The current deployment remains blocked by GHSA-7589-6fvf-x4pw and the lack of an authorized telecom provider verification integration. This runbook describes a safe migration sequence; it is not approval to modify the active database or a production-readiness claim.
