# Production Security Hardening Report

**Review date:** 2026-12-13  
**Baseline:** OWASP ASVS 5.0 Level 2, with applicable financial controls  
**Release decision:** **BLOCKED** pending independent review and customer deployment verification.

## Executive summary

The reviewed workspace had a high-severity transitive dependency advisory affecting `effect@3.20.0` through Prisma 7.10.1. The reviewed override installs `effect@3.22.1`. The validated npm 11.21.3 toolchain reports a valid full tree and zero advisories in full and production audits; an earlier clean install and the full local release QA also passed. The machine's older npm 11.13.0 reports the override as invalid, so the release installation must use the validated toolchain and lockfile. An official compatible Prisma patch remains preferable.

Production controls were hardened for administrator 2FA, public registration, security headers, request timeouts, and fail-closed QA database isolation. An isolated PostgreSQL cluster was used for migrations and browser/API QA; no main database or Neon endpoint was used. A stale approval-list refresh race found in the comprehensive browser run was fixed; the comprehensive browser suite subsequently exited successfully.

This is a repository-level engineering review, not certification or proof of complete ASVS coverage. No production deployment, remote Vercel/Neon configuration, or paying-customer environment was accessed.

## Findings and remediation

| Severity | Finding | Status |
|---|---|---|
| High | `effect@3.20.0` matched GHSA-7589-6fvf-x4pw / CVE-2026-121707 through Prisma's config package. | Mitigated with the tested 3.22.1 override. npm 11.21.3 reports a valid tree and zero audit advisories; the older local npm 11.13.0 still reports an invalid tree. |
| Medium | Production defaults allowed public registration and did not enforce admin 2FA. | Fixed in application configuration: registration defaults off; admin 2FA is mandatory and an unenrolled admin cannot sign in. |
| High | Administrator sign-in lacked verified email OTP enforcement. | Replaced the interrupted authenticator flow with Email OTP. Password-only administrator login creates no session; protected API access begins only after the code is verified. |
| Medium | API security headers and explicit server request timeouts were incomplete. | Added CSP and standard browser protections; configured header, request, keep-alive and socket request limits. |
| Low | Out-of-order approval status requests could overwrite a newer filter result. | Fixed with request-version guarding; comprehensive browser rerun passed. |
| Medium | Authorized backup downloads returned 404 after successful backup creation. | Fixed private archive streaming; isolated backup, download, restore and readback passed. |
| Informational | Customer database grants and remote deployment posture cannot be proven from local source and isolated test access. | Disposable role separation tests passed; deployment owner must verify the actual customer roles and network policy. |

## Evidence collected

- Full dependency audit and production-only audit: zero advisories after the override. Re-run on 2026-12-09: both `npm audit` and `npm audit --omit=dev` reported `found 0 vulnerabilities`. See release blocker above; these results do not correct the dependency-tree incompatibility.
- Installed versions: `prisma@7.10.1`, `@prisma/config@7.10.1`, `effect@3.22.1`. The root override replaces the exact vulnerable transitive pin. npm 11.21.3 reports a valid tree and zero full/production audit advisories; npm 11.13.0 reports `ELSPROBLEMS`. The validated installation toolchain is required until an official compatible Prisma release replaces the override.
- Clean lockfile installation (`npm ci`, prior verification), Prisma client generation (`Prisma 7.10.1`) and Prisma schema validation: passed. The validation command was `npm exec --workspace backend -- prisma validate --config prisma7.config.ts`.
- All 30 migrations applied to fresh isolated PostgreSQL databases. No migration was applied to the configured main database or Neon.
- Email OTP database-free backend tests: 16 passed, including HMAC binding, constant-time comparison, TLS SMTP configuration, localized templates, security policy and finance/access regressions.
- Email OTP isolated integration coverage passed for production administrator policy, one-time provisioning, email ownership verification, keyed HMAC storage, no pre-verification session, resend cooldown/invalidation, expiry, five-attempt and persistent account/IP limits, replay/concurrency rejection, verified email change, session revocation, recovery and isolated backup/restore.
- The migration fixture retained legacy authenticator values as inert data, removed prior sessions/challenges and enabled mandatory administrator Email OTP. System settings and registration QA passed against another fresh isolated database.
- Production Prisma configuration rejects identical runtime and migration database identities. Actual customer role grants and network restrictions remain unverified.
- Comprehensive browser suite exited successfully after the approval-filter race fix: scoped authorization and assignment checks, 9 CRUD modules, employee archive/restore, English/Pashto/Dari, RTL/LTR, theme persistence, four viewport widths, and PWA manifest/service worker/offline behavior passed. API coverage included 21 endpoints, finance/inventory, login/2FA, settings and restart persistence.
- Temporary test DB names are unique and generated by the harness. Harnesses reject remote/Neon URLs and user-supplied DB-name overrides, verify `current_database()` before writes, and only drop their own generated DB after connections close.
- Isolation rejection probes against all three QA harnesses passed for a Neon `DATABASE_URL_UNPOOLED`. Final isolated-cluster inventory showed no `m2u_topup`, QA or security-QA databases; the temporary PostgreSQL server and its test data directory were stopped and removed.
- A redacted heuristic scan of the current source, frontend build output and added Git history found no private-key headers, AWS access-key IDs or JWT-shaped values. Three credential-shaped PostgreSQL URLs were confined to `.env.example`, `DEMO_SETUP.md` and a smoke-test sample. Dedicated Gitleaks/Semgrep/ZAP binaries were unavailable, so this is not a comprehensive secret or SAST/DAST scan.

## Coverage status

| Phase | Result | Scope and limits |
|---|---|---|
| 1. Dependencies | **PASS locally** | Validated npm 11.21.3 reports a valid current tree and zero full/production audit advisories. Earlier clean install passed; npm 11.13.0 reports the override invalid. |
| 2. Authentication | **PARTIAL** | Email OTP provisioning, recovery, session revocation and mock SMTP passed isolated tests; owner reports real Gmail delivery/admin login passed. Customer mailbox recovery and deployment session checks remain. |
| 3. Authorization | **PARTIAL** | Selected role/module and assignment restrictions exercised by isolated regression suite. Not every role × endpoint × verb/export combination was tested. |
| 4. Backend/API | **PARTIAL** | Headers, request limits, error handling and selected validation paths reviewed. No comprehensive DAST, SSRF/command injection fuzzing, or exhaustive endpoint schema validation. |
| 5. Financial integrity | **PARTIAL** | Finance/inventory and accounting regressions tested in isolation; no exhaustive concurrency matrix across every transaction type or provider reconciliation workflow. |
| 6. Database | **PARTIAL** | Thirty migrations and isolated runtime, migration and backup role tests passed. Actual customer grants and remote network policy remain deployment checks. |
| 7. Frontend/PWA | **PARTIAL** | CSP/cache/service worker and browser regression inspected. External production integrations and every browser combination were not tested. |
| 8. Files/backups | **PARTIAL** | Authorized download and nonempty isolated backup/restore comparison passed. Production retention, encryption and restore authorization remain deployment checks. |
| 9. Secrets/history | **PARTIAL** | Gitleaks source/history found one previously reviewed documentation false positive; Trivy found zero issues. Private environment and customer credential rotation remain outside local scope. |
| 10. Production config | **PARTIAL** | Production fail-closed defaults and headers implemented. HTTPS termination, secrets, CORS, CSP host allowlists and Vercel configuration require customer-environment verification. |
| 11. Audit/monitoring | **PARTIAL** | Existing audit events reviewed; immutability, alert delivery and incident monitoring were not independently proven. |
| 12. Security testing | **PARTIAL** | Gitleaks, Trivy, Semgrep and passive ZAP ran locally. Handwritten Semgrep scan: 108 files, zero findings/errors. Generated Prisma files remain a parser coverage limit; ZAP did not run active attacks or a full crawl. |
| 13. Regression | **PARTIAL** | Later local release QA exited 0: 44 unit/guard tests, 157 selected authorization cases, financial checks and browser flows; eight legacy workflows passed. Current error/password browser QA passed. Customer deployment remains untested. |
| 14. Handover | **PASS** | Checklist, deployment, backup and audit documents added. |
| 15. Release gate | **BLOCKED** | Independent semantic review and customer-controlled environment, network, SMTP, migration, backup, rollback and post-deployment checks remain. |

## Required before customer release

1. Pin the validated npm 11.21.3 installation toolchain and review the Effect override in the release diff; adopt an official compatible Prisma patch when available. Do not ship based solely on `npm audit`.
2. Verify first-administrator enrollment-only access and private recovery-code handoff in the customer deployment.
3. Verify a least-privilege runtime PostgreSQL role separate from the migration role and restrict database network ingress.
4. Verify TLS, frontend origin/CSP allowlists, secret storage, backup restore, alerting and production error handling in the customer deployment without exposing credentials.
5. Complete the remaining test coverage listed above and require zero unresolved confirmed findings.

## Historical verification record (2026-12-09)

- `npm.cmd run lint`: PASS.
- `npm.cmd run build`: PASS (Vite 7.3.8 frontend build and backend syntax checks).
- `npm.cmd audit`: PASS, 0 advisories (registry access required).
- `npm.cmd audit --omit=dev`: PASS, 0 advisories (registry access required).
- `npm.cmd ls --all`: FAIL, `ELSPROBLEMS`; `effect@3.22.1` does not satisfy Prisma's exact `3.20.0` declaration.
- Prisma client generation: PASS, generated client 7.10.1.
- Prisma schema validation: PASS.
- Backend unit suite: PASS, 12/12.
- `scripts/security-isolated-qa.mjs`: PASS against a fresh disposable loopback database; migration count 30; the generated database was dropped and cleanup verified. No main database or Neon was used.
- `scripts/email-otp-browser-qa.mjs`: PASS in real Chrome on mobile, tablet and desktop; English, Pashto, Dari, RTL/LTR, light/dark themes; keyboard typing with focus checked after every digit, clipboard copy/paste, deletion, resend reset, invalid-code handling and back-to-login.
- SMTP integration used a local mock server. Production SMTP credentials and mailbox deliverability have not been supplied or verified; set them before customer release.
- `git diff --check`: PASS; Git emitted only line-ending conversion warnings.
- Earlier real-browser comprehensive QA: PASS as described above. This review did not rerun the browser suite, DAST, or dedicated secret scanners.
- Registry-restricted audit attempts inside the sandbox failed to reach npm; successful audit results above came from approved registry-access reruns.

## Current gate update — 2026-12-13

- **PASS:** Real Chrome error/password browser QA: required-field messages, keyboard password toggle with focus/cursor restoration, failed/offline value retention, English/Pashto/Dari, RTL, Light/Dark/System and 390/768/1440 px layouts. No runtime, console, network or CSP errors were reported.
- **PARTIAL:** Static frontend inspection found the shared `PasswordInput` used for password fields in the application and settings UI, and localized error mapping used across the main app. The browser script exercises representative login/registration failures; every server error on every module was not independently replayed.
- **PASS:** Validated npm 11.21.3 `ls --all --json` exited 0. Full and production npm audits each exited 0 with zero advisories. Machine npm 11.13.0 still exits 1 for the Effect override; use the validated toolchain. Earlier clean `npm ci` with npm 11.21.3 installed 402 packages, and the full local release QA exited 0.
- **PASS:** Existing isolated release QA: three separate PostgreSQL roles; runtime DML allowed and DDL denied, backup role read-only, migration role separate; 157 selected HTTP authorization cases, financial postings and journal balance, 17 guard/database tests, and prior browser checks. Existing nonempty backup/restore rehearsal passed with row/trigger comparisons. These were not repeated because current changes did not affect those paths.
- **PASS:** Current Gitleaks 8.30.1 found the same single source/history `generic-api-key` match in `STAGE_PROGRESS.md` line 15, previously reviewed privately as QA prose, a false positive. Trivy 0.77.0 found zero issues. Semgrep 1.189.0 scanned 108 handwritten files with zero findings and zero errors. The full snapshot scan had three partial parses in generated Prisma code plus four lexical errors from temporary audit JSON files, which were removed. Generated Prisma parsing remains a coverage limit.
- **REVIEW:** OWASP ZAP 2.17.1 isolated passive scan completed with QA exit 0. Twelve selected unauthenticated/authenticated GET responses matched expectations. It found one informational alert 10109 (Modern Web Application) and no high/medium/low alerts. Active scanning and full crawl were not performed.
- **EXTERNAL EVIDENCE:** The owner manually confirmed real Gmail SMTP delivery and administrator Email OTP login. Automated tests use mock SMTP; this review did not handle production credentials.
- **BLOCKED:** Independent semantic review of the full release diff and customer-controlled deployment checks are still required. This report does not authorize deployment.

## References

- [GitHub security advisory GHSA-7589-6fvf-x4pw](https://github.com/advisories/GHSA-7589-6fvf-x4pw)
- [Prisma upstream issue tracking the dependency fix](https://github.com/prisma/orm/issues/31125)
