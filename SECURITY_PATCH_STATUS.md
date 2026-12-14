# Security patch — verification and release decision

**BLOCKED — review and test candidate, not production-ready.**

This patch was made against the exact uploaded source archive. The archive already contained Email OTP, a new migration, a provisioning CLI and OTP tests. The patch does not replace the entire application or modify financial formulas.

## Actual verification in the working environment

- 18 dependency-free Node unit tests passed, including OTP HMAC, account/session binding, legacy migration gate, expiry/resend bounds, address parsing, role-policy cases, finance and commission.
- All changed JS/MJS files passed `node --check`; the changed React JSX parsed with TypeScript's JSX parser.
- 92 literal route registrations inventoried; static role-policy evaluation only, not HTTP endpoint verification.
- `npm ci --ignore-scripts --offline --no-audit --no-fund` failed because a required package was not cached (`zeptomatch`). No full dependency installation, npm audit, lint, Vite build, Prisma generation, migration execution, PostgreSQL integration or browser test was completed here. The supplied lockfile is unchanged.
- No main database, Neon, real SMTP, Git remote, deployment, or customer server was accessed.

## Phase status

| Phase | Status |
|---|---|
| Interrupted TOTP cleanup | Existing source already implements Email OTP; migration gate added; integration pending |
| Email OTP | Hardened source; unit checks pass; database/concurrency tests pending |
| SMTP | Validation, TLS, timeouts, single mailbox, acceptance checks; real/mock delivery pending |
| Frontend | Existing OTP UI preserved; two-step email change and password-change logout updated; browser pending |
| Admin provisioning/migration | Offline identity attestation and recovery added; actual migration pending |
| Dependencies | BLOCKED: existing Prisma/Effect override unchanged; no fresh audit or compatible resolution verified |
| Session security | Source fixes and new revocation migration; integration pending |
| Authorization | Case and administrator-only gate fixes; static inventory; exhaustive HTTP matrix pending |
| Database | Read-only privilege diagnostic added; separate roles not provisioned or tested |
| Financial integrity | Existing formulas unchanged; finance/commission unit tests passed; full regression pending |
| Backup/restore | File permission/symlink checks and non-force cleanup; QA fingerprint comparison added but not executed |
| Frontend/PWA | Existing PWA retained; complete cache/CSP/browser tests pending |
| Security scanning | Gitleaks, Semgrep, ZAP not executed |
| Integrated QA | Updated isolated security harness; not executed; older comprehensive/modal QA still assumes password-only login and needs mock SMTP adaptation |
| Customer handover | Instructions provided; real deployment, monitoring, backup retention and recovery verification pending |

## Database roles

Use a dedicated non-owner runtime role, separate migration owner, and separate read-only backup role. The supplied Prisma production config already checks different runtime/migration usernames. `scripts/check-runtime-privileges.sql` is a read-only diagnostic, not a role setup script. The existing in-app backup/restore implementation still uses the runtime connection; a least-privilege runtime role cannot create restore databases. Use an authorized offline DBA backup/restore procedure until this is separated and tested. Do not grant CREATEDB to the production runtime merely to make the restore button work.

## Test on the owner machine

Use Node 24 and the reviewed lockfile. Run from the project root:

```powershell
npm.cmd ci
node --test backend/scripts/auth-state.test.js backend/scripts/email-otp.test.js backend/scripts/access-security.test.js backend/scripts/finance.test.js backend/scripts/commission.test.js
npm.cmd run lint
npm.cmd run build
npm.cmd audit
npm.cmd audit --omit=dev
npm.cmd ls --all
```

The existing dependency override may still make `npm ls --all` fail. Do not force an audit fix or hide that failure.

For the updated security integration harness, use an explicitly provisioned, separate disposable local PostgreSQL cluster (not the main application cluster or Neon). Set `QA_MAINTENANCE_URL` to an explicit `postgresql://USER:PASSWORD@127.0.0.1:PORT/postgres` URL without query parameters. The harness creates uniquely named disposable databases, uses a mock SMTP server and checks restored table fingerprints, indexes and constraints. Do not put the real customer database URL here. The older comprehensive and modal harnesses must be adapted to the OTP flow before running them; do not run them with real SMTP credentials.

```powershell
node scripts/security-isolated-qa.mjs
```

Run the dedicated OTP browser test with its required Chrome/Playwright setup, then adapt and rerun the integrated regression with mock SMTP. Complete actual email delivery testing, role separation, backup/restore with synthetic financial data, dedicated security scans, HTTPS and monitoring checks before approving release.
