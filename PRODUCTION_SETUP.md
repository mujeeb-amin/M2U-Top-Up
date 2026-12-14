# M2U & Top-Up — production release add-on

Prepared against the uploaded M2U-Latest-Source.zip (31 migrations). This is a release aid, not production approval. It does not change business logic, UI, auth, schema or existing migration SQL. Local automated PASS is the supplied prior report, not a fresh run by this add-on.

## 0. Install and verify locally

Stop Codex edits. Extract the add-on outside the project. Run Apply-Production-Addon.ps1 without -Apply to check exact file hashes; then run it with -Apply. It backs up replaced files outside the repository. Never copy the whole archive over your source blindly. Review `git diff`, `git status --short` (including new files).

Use Node 24.x and the previously validated npm 11.21.3. Do not run npm audit fix --force. The add-on separates Prisma client generation from migration configuration, avoiding a production build requiring migration credentials. No dependencies changed. The lockfile is unchanged. Confirm on your actual toolchain:

```powershell
$npmCli = "$env:LOCALAPPDATA\M2U-Security-Tools\reports\npm-Diw76b\npm-11.21.3\cli\package\bin\npm-cli.js"
if (!(Test-Path -LiteralPath $npmCli)) { throw "Locate the previously verified npm 11.21.3 CLI first." }
node $npmCli --version
node --test backend/scripts/release-safety.test.mjs
node $npmCli run db:generate --workspace backend
node $npmCli run lint
node $npmCli run build
git diff --check
```

Stop on any nonzero exit. For nested npm commands, ensure the npm executable resolved on PATH is also 11.21.3 (use your previously verified QA toolchain/shim); merely invoking the candidate at the top level is not sufficient. Re-run the relevant clean install, dependency gate, isolated QA and static scan before release. Test generation in an isolated checkout with no .env, no DATABASE_URL or DATABASE_URL_UNPOOLED, and NODE_ENV=production. Do not run `migrate deploy` to test generation. The no-datasource Prisma generation config needs verification on installed Prisma 7.10.1; the add-on has not run it against that version.

## 5. SMTP and actual Email OTP

```powershell
if (!(Test-Path .\.env.release)) { Copy-Item .\RELEASE_ENV_TEMPLATE.txt .\.env.release }
notepad .\.env.release
```

Do not overwrite an existing `.env.release`; if it exists, edit it instead. Git ignores `.env.*` except `.env.example`. Use a dedicated sender. Gmail is only an example: enable Google 2-step verification and use an App Password if supported, not the normal account password. Port 465 uses implicit TLS; port 587 uses STARTTLS and `SMTP_SECURE=false`. Never disable certificate validation.

For an existing environment, privately copy its existing valid HMAC key into the release configuration. Do not rotate it accidentally. For a genuinely new environment only, keep the template placeholder and run:

```powershell
node backend/scripts/configure-release-key.mjs .env.release --new-environment
```

This writes a random key directly to the private release config without displaying it. It preserves an existing valid key in that file, but cannot determine whether a separate deployed environment already has a key. Do not replace your existing `.env` or its database URL.

```powershell
node backend/scripts/production-release.mjs smtp .env.release
```

The command sends one test message via the existing SMTP implementation after you type the exact recipient confirmation. The message contains a random sample code, NOT a usable login challenge. SMTP acceptance does not guarantee inbox delivery. Check your mailbox. For real local OTP testing, copy only the seven SMTP/HMAC keys into the intended test environment's `.env`, preserving existing DB settings and the existing key if valid. Use an authorized test account with a real controlled mailbox, on a disposable migrated DB. Do not change existing administrator email directly in SQL. See EMAIL_OTP_SETUP.md for offline provisioning/recovery with independent identity verification.

## 6. Independent review and database preflight

An independent reviewer must review the exact release diff and the actual accounting/authorization semantics, not merely read a PASS report. Use FINAL_RELEASE_CHECKLIST.md, FINAL_LOCAL_RELEASE_REPORT.md, SECURITY_STATIC_REVIEW.md, SECURITY_AUDIT_REPORT.md and MIGRATION_AND_ROLLBACK_PLAN.md. The previous Semgrep generated-file limitation remains; the new add-on is not covered by that old scan. Gitleaks prose false positive remains documented. Review provider integration and reconciliation as applicable.

Fill `.env.release` privately. For remote PostgreSQL use certificate-verified TLS. Use a distinct migration owner, restricted runtime role and read-only backup role; no runtime schema ownership, CREATE, TRUNCATE or migration metadata access. For Neon use a pooled runtime URL and direct migration/backup URLs. The helper intentionally rejects arbitrary URL options, shared roles and ambiguous targets. Provider role setup and certificate trust must be done by the authorized database operator; do not automatically grant all privileges. Review `scripts/check-runtime-privileges.sql`. Test actual DML grants in a clone. For PostgreSQL 18 pg_dump/restore use `RELEASE_PG_SSL_ROOT_CERT=system` if supported, otherwise a trusted CA file. Prisma CLI TLS URL support must be checked with the installed version in the clone; do not relax certificate verification to get a pass.

```powershell
node backend/scripts/production-release.mjs preflight .env.release
```

This connects read-only to the explicitly configured target. It checks exact migration history/checksums, basic role privileges, selected journal/stock invariants and triggers if the schema supports them. It does not verify every grant, balance, constraint or business rule. Stop on failure. For a new empty DB, the checks may pass without business tables; initial provisioning is a separate approved operation.

## 7. Backup, clone rehearsal, migration, deployment

Only the authorized owner may approve these steps. Freeze writes at the intended target and preserve the prior application version and private environment. Ensure encrypted backup storage and restricted ACLs; the helper does NOT encrypt files or verify ACLs. Do not upload a dump to chat. For an existing customer DB, use a fresh consistent backup, never a demo seed.

```powershell
node backend/scripts/production-release.mjs backup .env.release
```

Type the requested confirmation only after writes are frozen and storage is encrypted. The script uses pg_dump custom format, checks pg_restore archive listing and records SHA-256 and migration history. It prints a private archive path. The backup role must be able to read all required objects; review RLS, sequences and provider-specific privileges.

Create a separate empty `m2u_release_clone_*` database with a dedicated owner and runtime role. No customer traffic, external provider calls or real customer email. Set its exact direct URL and name in `.env.release`. Use the actual printed path in place of the example:

```powershell
$archive = 'C:\PRIVATE_ENCRYPTED_STORAGE\M2U\m2u-REPLACE.dump'
node backend/scripts/production-release.mjs restore-clone .env.release $archive
node backend/scripts/production-release.mjs migrate-clone .env.release $archive
```

The restore never drops objects or creates a database; it restores only into the explicitly named empty clone, in a single transaction, without original owner/ACL grants. The clone migration uses the clone URL and separate runtime role. Both steps create evidence files beside the dump. Compare all preexisting business records, row fingerprints, constraints, indexes, grants and account state with the source snapshot. Expected session/challenge revocation is not data loss. Rehearse the actual application on the clone; use synthetic controlled email addresses. Do not send OTP to real customers from the clone.

Only after independent signoff, clone validation, owner approval and fresh backup evidence with writes still frozen:

```powershell
node backend/scripts/production-release.mjs migrate .env.release $archive
node backend/scripts/production-release.mjs verify-db .env.release
```

The migrate command requires matching backup, restore and clone-upgrade evidence, the same migration fingerprint and exact typed confirmations. Evidence files are not tamper-proof approvals. Do not edit them to bypass a gate. No automatic grants, seed, reset, drop, deployment or push. After migrations, the owner must apply reviewed runtime/backup grants to new objects. If verify-db fails, keep writes frozen. If any command fails or times out, inspect actual state privately; do not blindly retry. For a fresh empty database, use the owner-approved provisioning process and migration role; the backup/restore gate is intentionally strict.

### Vercel environment (customer, not the old demo)

The old VERCEL_SETUP.md describes an earlier fictional demo, including older TOTP configuration and seed scripts. Do not run its migration/seed commands against this release or customer data. Review commercial hosting terms, quotas, network/TLS and actual service routing with the owner. Do not enable paid services without approval.

Backend-only runtime secrets/flags:
- `DATABASE_URL`: restricted runtime URL, pooled if applicable
- `EMAIL_OTP_HMAC_KEY`: stable private 64 hex characters
- `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM`
- `DEMO_MODE=false`, `PUBLIC_REGISTRATION_ENABLED=false`, `REGISTRATION_REQUIRE_ADMIN_APPROVAL=true`
- `DATABASE_POOL_MAX=2` (adjust only after provider capacity review)
- `FRONTEND_ORIGIN`: exact HTTPS origin, no trailing slash
- production NODE_ENV (normally provided by host)

Frontend public build flags: `VITE_DEMO_MODE=false`, `VITE_PUBLIC_REGISTRATION_ENABLED=false`.
Do NOT upload `.env.release`, migration/backup/clone URLs, passwords, keys, private logs or dumps to Vercel or GitHub. No secret in VITE_* variables. The generation config is intentionally separate so build needs no migration credentials. Confirm Node 24 and npm 11.21.3 dependency reproducibility in the actual hosting build; do not assume host uses the local npm candidate. Review all source files and Git history for secrets before approved commit/push. Deploy the matching code only after migration and backup gates; no automatic deployment in this add-on.

## 8. Verify online and deliver

```powershell
node backend/scripts/production-release.mjs verify-web .env.release
```

After explicit confirmation, this performs only six ordinary HTTPS GETs (home, health, four protected endpoints), no redirects, no credentials, no active scanning. It checks strict CSP, HSTS, nosniff, frame protection, API no-store and unauthenticated rejection. This does not prove DB connectivity: health is a liveness endpoint. Use authorized browser tests for real admin OTP, scoped roles, registration disabled, dashboard and all relevant pages, languages, responsive behavior, PWA, CSP violations, console and failed requests. Verify financial records and audit events read-only, monitoring and error rates. Do not reopen writes until the owner accepts the result.

## Rollback

If failure occurs before writes reopen, keep the service offline. Preserve the failed DB for investigation. Restore the verified pre-change archive to a **new** isolated database, verify all data, roles and constraints, and switch the prior app/environment to the restored target only with owner approval. Revoke restored sessions/challenges before reopening. Do not use the clone restore helper to overwrite production. If writes have reopened, never restore an older backup over new transactions: freeze activity and reconcile with the financial owner. See MIGRATION_AND_ROLLBACK_PLAN.md.

## Verification limitations

This package was prepared from source inspection and local syntax/guard tests, not a running copy of the customer's project. No actual SMTP, PostgreSQL, Prisma 7.10.1 generation, Windows PowerShell, Neon, Vercel, production migration or independent financial signoff was performed here. The new scripts must first be tested on a disposable database and an authorized test mailbox. No production readiness claim.
