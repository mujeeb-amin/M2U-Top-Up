# Afghan Power

Afghan Power is a PostgreSQL backed M2U and top-up management application with a React/Vite interface and Express API. This repository is a development build. See [FINAL_QA_REPORT.md](FINAL_QA_REPORT.md) for verified behavior and release limits.

## Requirements

- Node.js 22.18+ or 24.11+, npm, PostgreSQL 15+
- A separately approved target database and a backup before applying migrations to any existing installation
- HTTPS and a secure origin for production PWA installation

## Setup on Windows

1. Copy `.env.example` to `.env` and set the PostgreSQL connection. Keep `.env` private.
2. Install and generate the client:

   ```powershell
   npm.cmd ci
   npm.cmd run db:generate --workspace backend
   ```

3. Review `backend/prisma/migrations` and the intended `DATABASE_URL`. Apply migrations only to a database you have approved for modification:

   ```powershell
   npm.cmd run db:migrate:deploy --workspace backend
   ```

4. For a new database only, seed the first administrator with a unique password of at least 12 characters using the documented `ADMIN_EMAIL` and `ADMIN_PASSWORD` environment variables and `npm.cmd run db:seed --workspace backend`. Do not seed an established database.
5. Run `npm.cmd run dev`; open `http://localhost:5173`. The API health endpoint is `http://localhost:4000/api/v1/health`.

The QA script `node scripts/comprehensive-qa.mjs` creates a uniquely named disposable PostgreSQL database, applies all migrations there, and routes its browser tests to API port 4010. It never applies migrations or fixtures to the configured active database. It requires a local PostgreSQL maintenance credential and installed Chrome. Review the script and environment before running it.

## Features

The application supports purchases, pending and draft sales, successful/failed sale resolution, pending sale cancellation, inventory transfers, branch and agency assigned users, customer and supplier records, finance postings, and configurable, approval-gated finance/purchase/transfer reversals by operation type and currency. Reversal postings wait for approval and create balanced compensating accounting entries or inventory movements while preserving the original transaction. Refunds of successful sales are blocked without verified provider confirmation. Other features include journals, trial balance, profit/loss, reconciliation, filtered CSV and native XLSX exports, print/PDF, three languages, RTL/LTR, and light/dark themes. Master records with history are deactivated instead of hard deleted and may be restored. Finalized financial records are append-only at the database level where protected by migration.

The PWA caches only the offline shell, icons, and other non-sensitive static resources. API responses and financial data use `no-store`; the service worker bypasses API calls and all writes. Financial transactions require a live connection and server authorization. An offline fallback explains this to the user. The app must be served on HTTPS or localhost for service workers and installation. Browser installation prompts vary by platform.

The API enforces role allowlists and scoped record access for branch managers and agency users, including cross-record validation. Existing users and customers with missing assignments need an administrator to assign their branch or agency before scoped workflows work. Do not infer that a visible UI control grants permission; the API is authoritative.

## Verification

```powershell
npm.cmd run lint
npm.cmd run build
node --test backend/scripts/finance.test.js
npm.cmd run smoke --workspace backend
node scripts/comprehensive-qa.mjs
```

`STAGE_PROGRESS.md` is the implementation checklist. The active database was not migrated as part of the QA work. The unresolved Prisma/Effect advisory `GHSA-7589-6fvf-x4pw` remains a production release blocker. Provider integration, historical financial backfill and independent agency books remain incomplete. Do not treat isolated QA as a production sign-off.

## Current stabilization status

The ERP sidebar follows the approved operations, inventory, contacts, accounting, HR, reports and administration groups. A focused Playwright check covers the current navigation model and responsive behavior; it did not exercise full application or database-backed workflows. Do not treat this build as production ready. See FINAL_QA_REPORT.md and STAGE_PROGRESS.md for exact evidence, outstanding financial controls and the unresolved security advisory.

The latest forward-only period-integrity migration adds database guards for closed journal lines and backdated records. Run migrations only on an explicitly approved target after backup. Reversal approval is implemented; inventory-adjustment approval, scoped accounting, provider-confirmed refunds and full period governance remain incomplete; see FINAL_QA_REPORT.md.

The approvals panel configures reversal policy by operation type and supported currency, displays pending reversal status/history, and permits requester cancellation. Approval revalidates current financial/inventory state and accounting periods before posting. Purchase and transfer reversals are also approval-gated. Broader Playwright QA has an unrelated intermittent CRUD delete-confirmation failure; the reversal-focused isolated API/UI run passed. See FINAL_QA_REPORT.md for actual evidence and release limits.

Use `node scripts/comprehensive-qa.mjs` for the broad isolated suite. To run its API suite plus focused reversal UI checks without the unrelated broad CRUD browser flow, set `QA_REVERSAL_FOCUS=1` before running it. Both commands create a uniquely named disposable database; neither targets the active database. See FINAL_QA_REPORT.md for the latest recorded results.

Payment allocations and currency exchange can be gated by the existing approval policies. Approval decisions revalidate available financial balances, and FX preserves the requested rate snapshot. Policy setup remains API-only; consult FINAL_QA_REPORT.md for usage and remaining limits.

### Financial reversal stabilization (2026-12-03)

Finance, purchase, and transfer reversals require the existing configurable approval policy and preserve original records. Approval revalidates authorization, scope, balances, linked records, inventory, and accounting-period state before posting a balanced compensation. Successful telecom sale reversal remains blocked until an actual provider reversal is verified; the application does not fabricate confirmation. No database schema change was needed for this work.

The focused isolated reversal test and reversal-only Playwright path passed. An earlier comprehensive browser run timed out waiting for `.hero`; the later Stage 2 run and its resolution are described below. All database tests used isolated PostgreSQL databases with existing migrations; the active `m2u_topup` database was not accessed. The Prisma/Effect advisory `GHSA-7589-6fvf-x4pw` remains a production blocker. See FINAL_QA_REPORT.md for detailed evidence and limits.

### Stock Adjustments (Stage 2)

The Inventory sidebar now includes Stock Adjustments. Users can submit a verified total stock count with a reason and optional evidence reference; the page shows total, reserved, and available stock and calculates the shortage or surplus. A different manager must approve before any inventory or ledger change. Approval rechecks the original stock and valuation snapshot, scope, reservations, and accounting periods. Shortages use INVENTORY_LOSS; surpluses use INVENTORY_ADJUSTMENT. Both create balanced AFN journals and inventory movements. Surpluses without a reliable weighted-average cost basis are blocked. Approved adjustments remain immutable. A second approval-gated reversal compensates an adjustment only when no later stock movement makes it unsafe.

Run `node scripts/stock-adjustment-qa.mjs` for the isolated PostgreSQL API and Playwright workflow. The latest full `node scripts/comprehensive-qa.mjs` run passed on an isolated database after correcting the test's login after offline navigation. The prior `.hero` timeout was a test session assumption: a fresh navigation has no in-memory login token. No new migration is required; QA applied the 16 existing migrations only to disposable databases. The active database was not accessed. The unresolved Prisma/Effect advisory `GHSA-7589-6fvf-x4pw` remains a production release blocker. See FINAL_QA_REPORT.md for the exact results and limitations.

### Accounting Period Closing (Stage 5)

Accounting Periods now supports period plans, audited close requests and independent administrator authorization for planned closes. Closing freezes posting tables while checking unresolved sales, pending approvals, balanced journals and inventory reconciliation. Closed totals remain available in the period detail disclosure. Existing administrator direct-close remains available for unplanned historical periods. Reopening, fiscal-year carry-forward and retained-earnings policies remain blocked until configured; supported corrections use approved compensation in an open period.

Forward migration 20261203030000_period_closing_controls adds period plans and additional closed-period posting guards. It was applied only to disposable QA databases; the active database was not accessed. Run node scripts/period-closing-qa.mjs for isolated closing and concurrency tests. Targeted tests, lint/build, Prisma validation and sidebar QA passed. The single comprehensive run failed at an older fixture expecting successful closing with a pending transfer approval; see FINAL_QA_REPORT.md. Stages 3 and 4 are still incomplete, and GHSA-7589-6fvf-x4pw remains a production release blocker.

### Approval Settings (Stage 3)

Administrators can now configure existing policies under Administration > Approval Settings. Select the operation and supported currency, enable approval and leave the threshold blank for every-request approval, or supply an approved threshold. Stock adjustments and financial reversals always require independent approval and cannot be disabled or thresholded. Stock adjustments require a manager. Existing pending requests preserve their original approver roles. Password and configured TOTP confirmation are required to save; every change is audited. The page displays inherited default policies until an operation-specific override is saved.

Run node scripts/approval-settings-qa.mjs for isolated PostgreSQL API and browser verification. Focused tests, lint and builds passed for this continuation. No new migration is required and no active database was accessed. See FINAL_QA_REPORT.md for the outstanding scoped accounting and release blockers.

### Stage 5 verification update â€” 2026-12-04

The corrected comprehensive QA suite passed on an isolated PostgreSQL database, followed by focused approval settings, period closing/concurrency, and sidebar checks. It applies the 17 existing migrations only to disposable databases. Stage 4 organizational ledger attribution and complete branch/agency accounting remain incomplete; a passing suite does not establish their completion. Closed-period reopening and fiscal-year carry-forward remain unsupported pending configured policies. The Prisma/Effect advisory GHSA-7589-6fvf-x4pw remains a release blocker. See FINAL_QA_REPORT.md for coverage and migration details.

### Scoped accounting and reconciliation â€” current checkpoint

Financial postings and FX can record an explicit branch and, where applicable, agency. Administration > Legacy ledger reconciliation provides evidence-backed, independently approved classification and cash-owner review. Branch reports and agency balances refuse to claim completeness when historical organization, cash ownership or transfer clearing is unresolved. Agency statements omit company cost details. Cross-branch inventory transfers use balanced clearing rather than revenue. Same-scope advance allocations are supported; unmatched scope is blocked pending an approved policy.

Run `node scripts/organization-posting-qa.mjs` and `node scripts/comprehensive-qa.mjs` against disposable PostgreSQL databases for verification. Current schema has 20 forward-only migrations, including journal organization, scope assignment and cash ownership reviews. Never deploy migrations to an existing database without explicit authorization, a verified backup and review of existing migration status and reconciliation requirements. The latest isolated comprehensive run passed; see FINAL_QA_REPORT.md for its scope and limitations. Successful telecom-sale refunds remain disabled without genuinely verified provider reversal, and Prisma/Effect GHSA-7589-6fvf-x4pw remains a production release blocker.

### Final stages 6â€“8 checkpoint (2026-12-04)

A successful-sale reversal request now captures the original sale/provider reference, reason, evidence reference and SHA-256 evidence digest. An independent manager can record an append-only internal evidence review and audit event. This internal review never creates a refund, journal or stock movement. Execution is deliberately blocked because no authorized provider verifier or contract exists. Migration 20261204040000_sale_reversal_verification is forward-only and adds one append-only evidence table.

Production startup requires an HTTPS frontend origin and 32-byte TOTP encryption key; secure responses include HSTS when requests arrive over trusted HTTPS. Session-token hashing, TOTP, rate limiting, no-store API responses, backend authorization, and the static-only PWA cache remain in place. See NATIVE_POSTGRES_SETUP.md for the staged upgrade instructions from the previously deployed 16 migrations to schema 21. Never reset or seed an existing database.

Targeted reversal QA passed on isolated m2u_reversal_qa_bba7d7c9 with 21 migrations. Comprehensive API and Playwright QA passed on isolated m2u_qa_codex_fac01018; Prisma validation/generation, lint and builds passed. The 20â†’21 rehearsal preserved all 31 pre-existing tables; schema-21 backup/restore matched 33 tables and trigger definitions. No active database was accessed. GHSA-7589-6fvf-x4pw remains a production release blocker, and genuine provider confirmation remains unavailable; implementation is locally testable, not production-ready.

### Final UI/UX polish â€” 2026-12-04

Approvals and Commissions operate as independent pages. Approvals includes status totals, search and pagination; Commissions provides Transactions, Contracts and Settings tabs, with searchable/paginated accrual history. Approval Settings now has a responsive layout; reason fields avoid browser password autofill; the password and two-factor header controls have distinct icons; stale notices clear on navigation. Dashboard empty charts no longer show misleading axis values.

A render-time compatibility helper repairs existing legacy text encoding so English, Pashto and Dari display correctly. The sidebar has been verified in expanded/collapsed modes, including all authorized icons, translated tooltips, RTL placement and 44x44 icon targets. Light/dark and desktop/tablet/mobile layouts were verified.

Focused verification passed on 2026-12-04: `npm.cmd run lint`, `npm.cmd run build`, and `node scripts/sidebar-navigation-qa.mjs`. See FINAL_QA_REPORT.md for exact coverage. Browser screenshots are stored in `qa-artifacts/ui-polish/`. No schema, accounting, permission or backend authorization changes were made in this UI-only update.

Collapsed-sidebar follow-up: the thick scrollbar is hidden in icon-only desktop mode, while navigation scrolling continues to work. The updated browser test and screenshot are included in the UI QA artifacts.

### Dashboard redesign — 2026-12-05

The dashboard now uses five colorful KPI cards, grouped summary cards, actual scope-limited backend metrics and charts, and detailed inventory, agency, sales, activity, low-stock, approval and system-health panels. AFN/USD remain separate, finance values follow existing permissions/scope, and absent health/data are not fabricated. Responsive screenshot captures are stored under `qa-artifacts/ui-polish/`. Focused Playwright, lint and build passed. The comprehensive browser run currently encounters a stale test expecting Approvals as a dialog; its isolated migrations, API integration and targeted financial/security tests passed. See `FINAL_QA_REPORT.md` for details.


The dashboard has returned to the original reference layout: welcome banner, five neutral KPI cards starting with Customers, and a main row for the seven-day sales/purchases trend, network sales, and quick actions. Existing permission-scoped summary and detail cards remain below. The chart title is translated in all three languages.

Pending and failed quick-action counters accept both the current summary object and the endpoint's top-level count fields for local-version compatibility.

Dashboard summary and secondary chart rows now adapt to the number of visible, authorized cards to avoid unused columns when a section is empty or hidden.

The seven-day chart's all-zero state now displays a zero baseline, daily markers, a zero axis label and an explicit no-data message; nonzero data still renders the sales and purchases trend lines.

Directory and Financial summary cards now appear immediately beneath the primary KPI cards, before charts and quick actions. Browser QA checks this ordering.

The five primary KPI cards now use larger icons, values and spacing on wide displays to match the latest reference, with smaller responsive sizes where needed to keep labels and currencies visible.

## Self-registration

Administrators manage public registration and its approval requirement under System Settings. `DEMO_MODE=true` or `PUBLIC_REGISTRATION_ENABLED=false` always blocks public registration. An explicit `REGISTRATION_REQUIRE_ADMIN_APPROVAL=true` always requires approval. When the flag is absent, newly configured installations default to requiring approval until an administrator changes the setting. When the flag is `false`, immediate activation is allowed and administrators can still require approval in Settings.

Public registration always creates a restricted `SALES` account with no assigned permissions. Pending accounts cannot sign in until approved. Approval and rejection require an administrator to re-enter their password and, if enrolled, a second factor. Policy changes apply to new registrations and leave existing decisions intact.

Security Settings configures password length for new and changed passwords, the maximum age of a session, and the sign-in attempt limit per account and IP per minute. The optional administrator 2FA requirement covers Security and Registration policy changes and registration decisions. Existing account enrollment and recovery are managed through the profile.
