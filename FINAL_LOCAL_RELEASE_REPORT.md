# Final local release verification

## 2026-12-13 targeted gate update

The current error/password browser QA exited 0 in Chrome across English, Pashto, Dari, RTL, three themes and mobile/tablet/desktop widths. Required-field messages, keyboard password visibility, focus/cursor restoration, failed/offline value retention and CSP/console checks passed. Validated npm 11.21.3 reported a valid current tree and zero full/production audit advisories. The installed npm 11.13.0 reports the Effect override invalid; pin the validated toolchain for release installation.

Gitleaks and Trivy reran on the current source: one previously reviewed documentation false positive and zero Trivy findings. A focused Semgrep scan of 108 handwritten files had zero findings and parse errors. Generated Prisma files remain a full-scan parser limit. Isolated passive ZAP QA exited 0 and reported one informational alert, with no high/medium/low alerts. Existing 157-case HTTP authorization, role separation, financial and nonempty backup/restore evidence remains applicable; these unaffected tests were not rerun. Independent review and customer deployment gates remain open.

Status: **PASS for local automated verification; REVIEW for production readiness**. This report records local checks only and does not authorize deployment.

## Results

| Check | Exit / result |
| --- | --- |
| npm 11.21.3 clean install | 0; 402 packages installed in prior verification; lockfile unchanged in this task |
| npm dependency tree | 0; no problems |
| Full npm audit | 0; zero reported vulnerabilities |
| Production npm audit | 0; zero reported vulnerabilities |
| ESLint | 0, including changed QA files |
| Frontend and backend production builds | 0 |
| Prisma Client 7.10.1 generation and schema validation | 0 each |
| Non-database unit tests | 0; 27 passed, 0 failed |
| Full isolated release QA with browser and dependency audit | 0 on final rerun; 17 guard/database tests, 157 selected HTTP authorization cases, financial posting checks, browser login/OTP/navigation/language/theme/PWA checks, historical migration and dependency gate passed |
| Nonempty disposable database backup/restore rehearsal | 0; migrations, a synthetic Branch row, custom-format dump, restore, table comparison and trigger comparison passed |
| Git diff whitespace validation | 0 |
| Eight database-backed legacy QA workflows | 0 overall on final combined rerun; all eight individual exits 0 |

The final full isolated release QA rerun passed all four jobs (overall exit 0). Separate npm 11.21.3 full and production audits also passed, with zero reported vulnerabilities. The 27 non-database and 17 guard/database tests total 44 passing tests.

## Legacy workflows

Each workflow created and dropped its own named database inside a disposable PostgreSQL cluster bound to `127.0.0.1` on a nonstandard port. The runner exited 0, stopped the cluster, and removed its temporary OTP mailbox. A follow-up `pg_ctl status` returned 3, confirming no server was running. Nested npm commands used the validated 11.21.3 candidate.

| Workflow | Latest exit | Original coverage retained |
| --- | ---: | --- |
| `approval-settings-qa.mjs` | 0 | Policies, approver independence, authorization, audit, browser languages and responsive UI |
| `archive-repro.mjs` | 0 | Archive/restore, networks/SIMs, browser workbook export |
| `edit-repro.mjs` | 0 | Record editing and browser assertions |
| `notification-qa.mjs` | 0 | Preferences, event filtering, branch isolation |
| `organization-posting-qa.mjs` | 0 | Scoped posting and reconciliation, independent approval, browser roles |
| `period-closing-qa.mjs` | 0 | Period closing and independent approval |
| `stock-adjustment-qa.mjs` | 0 | Inventory adjustments, approvals, journal integrity and responsive UI |
| `transaction-modal-qa.mjs` | 0 | Modal behavior, financial integrity, languages, themes and desktop/tablet/mobile |

## Defects and limitations

The prior fix passing each named QA database to Prisma migrations was preserved. The new `scripts/qa-email-otp.mjs` submits synthetic credentials to the real login endpoint, receives a generated code from a private loopback mock SMTP mailbox, verifies through `/login/verify-email-otp`, and waits for account cooldowns. Its browser helper also accepts the configured password-only response for already verified non-administrators. It never hardcodes a code or manufactures a session. Browser verification clears the code field before failure diagnostics. The eight legacy scripts now use this helper.

`scripts/release-qa/mock-smtp.mjs` binds only to `127.0.0.1` and accepts only synthetic `.test` recipients. `Run-Legacy-QA.ps1` starts and stops it alongside the disposable PostgreSQL cluster and restores environment variables. `transaction-modal-qa.mjs` now sets its generated OTP HMAC key in its in-process API environment. No production authentication or financial policy was changed.

The changed QA workflow files are the eight scripts in the results table. `FINAL_LOCAL_RELEASE_REPORT.md` and `FINAL_RELEASE_CHECKLIST.md` record the new evidence and production gates; `SECURITY_STATIC_REVIEW.md` replaces the superseded password-only QA failure note while preserving the scanner limitations.

Initial attempts exposed QA-only defects: Windows split a mailbox path with spaces, the browser helper assumed the English “Sign in” label, and the in-process modal API lacked its generated OTP key. These were fixed and affected workflows rerun. No confirmed production application defect was found in this task.

The loopback HTTP helper rejects remote URLs and redirects. Guard tests passed (2/2). Private logs and stopped disposable cluster directories remain under `%LOCALAPPDATA%` for review; temporary OTP mailboxes were removed.

The source tree contains extensive preexisting uncommitted changes in authentication, financial logic, generated Prisma files, frontend code, migrations, documentation and QA scripts. I performed a **self-review** of authentication/OTP and session binding, role/path authorization, financial assertions, database migration configuration, backup/restore, input validation, sensitive error handling, production configuration and security headers. A genuinely independent semantic approval of that broader application diff has **not** been obtained. No commit, push or deployment was performed.

Semgrep's three partial parse diagnostics on generated Prisma files remain a coverage limitation. Prisma regeneration and independent TypeScript parsing passed. Gitleaks' single source/history `generic-api-key` match in `STAGE_PROGRESS.md` line 15 was privately verified as ordinary QA prose and remains unsuppressed. See `SECURITY_STATIC_REVIEW.md`. The prior isolated Silent ZAP scan reported zero high/medium/low alerts and one reviewed informational alert (10109); it was not repeated because no production runtime or security header code changed in this task. The previous Semgrep scan predates the new QA helper, so it is not evidence of scanner coverage for that file.

## Release decision

Local automated gates passed. Production approval still requires an independent review of the full release diff and the owner-controlled SMTP, environment, migration, backup, rollback, Vercel and post-deployment gates in `FINAL_RELEASE_CHECKLIST.md`. This report does not claim production readiness.
