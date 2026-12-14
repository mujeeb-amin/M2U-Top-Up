# Release QA add-on — scope and use

This additive package is based on the 2026-12-09 source archive plus the previous 16-file security patch. It does not overwrite the later Codex session tests, dependency lockfile, ESLint config, or application code. It adds verification code, not a claim that all production defects have been repaired.

## Windows
Use Node.js 24.x, installed project dependencies and PostgreSQL 18 command-line tools. Stop the local Codex task before installing. Run from the project root:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\release-qa\Run-Release-QA.ps1 -Browser -DependencyAudit
```

The runner creates a separate loopback PostgreSQL cluster on a random port with a random password, runs independent QA jobs, then stops that cluster. It never migrates the existing application database. No real SMTP is used. The browser build goes to a temporary directory. If a job fails, its status is not PASS. Review failure output locally; do not paste credentials. If PostgreSQL tools or browser binaries are missing, supply the installed path or install with owner approval. Do not run as a Windows administrator unless required and reviewed.

For an already-running disposable cluster, set `QA_CONFIRM_DISPOSABLE=YES` and `QA_MAINTENANCE_URL` privately to an explicit loopback `/postgres` URL on a port other than 5432. It must be a separate cluster with a disposable superuser. Then run the individual scripts. Never point this variable at the main cluster. The role test creates and drops only uniquely named roles and databases.

## What is covered
- 11 guard unit tests; new JavaScript syntax checks.
- Selected HTTP authorization checks across all eight supported roles and a restricted account, admin-only routes, case/trailing slash, cross-scope customer read/write/delete and statements.
- Selected financial posting, duplicate reference, successful and failed sale, stock, debt and balanced journal checks.
- Runtime/migration/backup role separation and actual application queries under runtime role.
- Synthetic historical migration from before Email OTP to the current schema, table fingerprints and legacy-auth revocation.
- Optional real-browser smoke for OTP login, navigation, language, viewport, theme, PWA cache/offline.
- Read-only dependency gate: known Effect advisory floor, npm ls and bounded audits. It does not modify the lockfile.
- Source packaging with explicit source allowlist and limited secret heuristics.

## Still required
These are new tests, not exhaustive endpoint/financial/browser regression. The old comprehensive-qa.mjs predates the Email OTP flow and must be adapted and verified before it can count as current evidence. Run the existing targeted approval, reversal, period, transfer, commission, modal, PWA and other suites only after verifying their isolation and OTP compatibility. Complete a reviewed role-by-endpoint matrix including allowed and denied requests, IDOR on every scoped resource, and business-specific edge cases. Resolve the official Prisma/Effect compatibility blocker and verify clean install plus both audits. Run dedicated local Gitleaks, Semgrep and ZAP scans after approval; no scanner is installed or run by this package. Validate actual production DB role grants, backup/restore and SMTP. The source packager is not a secret scanner; inspect all selected files privately before sending. It excludes generated client files, node_modules, root patch bundles, backups, and test artifacts; regenerate Prisma after installation. No production release is approved.

To create a candidate source archive outside the project:
```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\release-qa\package-customer-source.ps1 -OutputZip "$env:USERPROFILE\Desktop\M2U-Candidate.zip"
```
