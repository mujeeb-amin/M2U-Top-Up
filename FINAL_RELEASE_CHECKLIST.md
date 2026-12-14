# M2U & Top-Up release checklist

Status: **local automated verification passed** for the eight legacy workflows and core release QA. Production approval remains pending an independent review and owner-controlled deployment gates. Passing local checks do not authorize production deployment.

## Before approval

- [x] Verify the current error/password browser flow in English, Pashto and Dari, RTL/LTR, three themes and mobile/tablet/desktop layouts, including keyboard focus and expected failure handling.
- [x] Rerun current Gitleaks/Trivy, focused handwritten Semgrep, and isolated passive ZAP checks; retain the documented false positive, generated-code parse limitation and informational ZAP alert for reviewer assessment.
- [x] Verify the current tree and full/production audits under validated npm 11.21.3; use the same toolchain for release installation.

- [ ] Review the complete source and lockfile diff, including generated Prisma output, security headers, QA harnesses and migrations. Confirm the intended release artifact excludes private scanner logs, dumps, QA artifacts, `.env`, and temporary databases.
- [x] Run the eight legacy workflows with a loopback mock SMTP sender that accepts only synthetic `.test` addresses. Verify the actual OTP challenge and verification steps; never disable authentication to make the tests pass. The clean combined run exited 0 with all eight workflows passing on separate disposable loopback databases.
- [ ] Keep the recorded Semgrep partial parse limitation for three generated Prisma files visible. Reconfirm generation and schema validation with the pinned Prisma toolchain. Keep the documented Gitleaks prose false positive unsuppressed or resolve it through normal review.
- [ ] Have an independent financial and authorization reviewer sign off on posting, reversal, reconciliation, scoped access, and backup/restore evidence.

## Production configuration and migration

- [ ] Store `NODE_ENV=production`, runtime `DATABASE_URL`, separate migration `DATABASE_URL_UNPOOLED`, `EMAIL_OTP_HMAC_KEY`, SMTP settings, and any private backup paths in backend-only secret storage. Check exact HTTPS `FRONTEND_ORIGIN`, pool limits, registration policy, and disabled demo mode. Do not put secrets in `VITE_*` variables.
- [ ] Verify authenticated SMTP over port 465 or 587, sender identity, delivery to every administrator mailbox, OTP expiry, resend behavior and operational recovery. Use a real test mailbox only under an approved production test plan; local QA uses a mock sender.
- [ ] Review all pending SQL and migration order against a restored clone. Verify separate runtime, migration and backup roles and required grants. Do not run migrations on the live database until the owner approves the maintenance window and backup evidence.
- [ ] Freeze writes, take a consistent encrypted backup, record checksum and recovery point, and rehearse restore into a new isolated database. Check table counts, journal balance, inventory, scoped records and authentication on the restored clone.

## Deployment and rollback

- [ ] Preserve the previous application version and environment privately. Define the go/no-go owner, maintenance window, monitoring contact and rollback trigger.
- [ ] Deploy the reviewed frontend/backend pair and Vercel configuration only after approval. Verify rewrite order, strict CSP, HSTS on HTTPS, other security headers, no API caching, service worker behavior, and exact allowed browser origin.
- [ ] After deployment, use authorized read-only checks for health, OTP login, role restrictions, key pages, journal balance, inventory and audit events. Review browser CSP violations, console errors, failed requests, SMTP delivery and error rates before reopening writes.
- [ ] If failure occurs before writes reopen, keep the service offline and restore the verified backup into a separate database before switching traffic. If writes have reopened, freeze activity and reconcile new transactions; never overwrite them with an older dump. Record all recovery decisions.
