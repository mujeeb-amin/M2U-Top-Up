# Production Security Checklist

Use this checklist for the customer environment. Do not record secrets in this file.

## Release gate

- [ ] Confirm the reviewed `effect@3.22.1` override and npm 11.21.3 lockfile tree still pass current full and production audits before deployment.
- [ ] Verify first-administrator provisioning, mailbox ownership proof, Email OTP login, SMTP delivery, and offline recovery in the customer environment.
- [ ] Complete outstanding checks in `SECURITY_AUDIT_REPORT.md`; security approval is blocked until then.
- [ ] Review and approve the exact release diff; keep changes uncommitted until approved.

## Before enabling production

- [ ] Set `NODE_ENV=production`, provide a random 32-byte hex `EMAIL_OTP_HMAC_KEY`, and store TLS SMTP credentials in backend-only secrets.
- [ ] Verify every administrator can access the provisioned mailbox; Email OTP is mandatory for administrators and cannot be disabled.
- [ ] Keep public registration off unless explicitly required. If enabled, require administrator approval and monitor registration requests.
- [ ] Use HTTPS for the full frontend/API path and set the exact HTTPS `FRONTEND_ORIGIN`; verify CORS and CSP against the actual deployment.
- [ ] Store `DATABASE_URL` in the deployment secret manager. Restrict PostgreSQL ingress to application and migration network identities.
- [ ] Use a least-privilege runtime DB role; use a separate restricted migration role only for release migrations.
- [ ] Configure connection pool maximum and request/proxy timeouts within the provider limits.
- [ ] Confirm production error responses do not disclose stack traces, SQL, credentials or personal data.
- [ ] Ensure demo mode/accounts are disabled; review permissions and remove unused accounts.
- [ ] Configure private backup storage, retention, encryption, restore authorization and an isolated restore drill.
- [ ] Verify audit event retention, alert routing, owner/on-call contact and incident response access.

## On every release

- [ ] Review dependency advisories and lockfile changes; run `npm.cmd audit` and `npm.cmd audit --omit=dev`.
- [ ] Run `npm.cmd ci`, Prisma validation/generation, `npm.cmd run lint`, `npm.cmd run build` and approved isolated regression tests.
- [ ] Review migrations and their required role; test against a disposable database first.
- [ ] Confirm no secrets, backups, test DBs, QA artifacts or private environment files enter the release artifact.
- [ ] Confirm service worker/API caching behavior and that the frontend build contains no private keys.
- [ ] Verify health checks, rollback plan and backup restore point before production rollout.

## After release

- [ ] Verify TLS, security headers, CORS, Email OTP login, access restrictions and audit events from an authorized client.
- [ ] Review alerts and error rates; reconcile financial postings and balances using read-only operational checks.
- [ ] Confirm no test accounts, test data or QA databases remain in the customer environment.
