# Temporary Vercel and Neon demo

This repository is prepared for one Vercel Services deployment with a separate, dedicated Neon demo database. The isolated loopback `m2u_topup_demo_*` database and the dedicated Neon demo database were migrated and seeded with fictional demo records for verification. No active local or production database was migrated or seeded. Do not use the active local database, a company database, or a production Neon project for this demo.

## Vercel configuration

Create or import the project using the repository root as the project directory, then set **Framework Preset** to **Services** in Vercel's Build and Deployment settings. Services are currently in beta on all plans. No paid feature should be activated for this demo.

The committed root configuration is:

```json
{
  "$schema": "https://openapi.vercel.sh/vercel.json",
  "services": {
    "backend": {
      "root": "backend",
      "framework": "express"
    },
    "frontend": {
      "root": "frontend",
      "framework": "vite"
    }
  },
  "rewrites": [
    {
      "source": "/api/(.*)",
      "destination": { "service": "backend" }
    },
    {
      "source": "/(.*)",
      "destination": { "service": "frontend" }
    }
  ]
}
```

The backend is an Express function exported from `backend/src/index.js`, which is configured as the backend service entrypoint in `vercel.json`. Vercel forwards the original API path, so the existing public routes stay under `/api/v1/*` (for example, `/api/v1/health` and `/api/v1/login`). The frontend uses relative `/api/v1` requests. There are no service bindings because the browser talks to the same-origin API through the public rewrite; internal binding URLs are only for server-to-server calls.

## Create a separate Neon database

1. In Neon, create a **new project dedicated to this demo**, using an available free plan if offered. Do not reuse the active local database or any existing production/company project. Keep the Neon project in a region reasonably close to the Vercel deployment.
2. In Neon **Connect**, copy both connection strings for the new project's default database: the pooled URL (hostname contains `-pooler`) and the direct, unpooled URL. These are private credentials.
3. Create a private, git-ignored `.env.neon-demo` in the repository root. Include the following names, filled only with values from the dedicated demo project:

   ```dotenv
   DATABASE_URL=postgresql://...-pooler.../demo_db?sslmode=require
   DATABASE_URL_UNPOOLED=postgresql://.../demo_db?sslmode=require
   DEMO_TARGET_NEON_HOST=direct-host.neon.tech
   DEMO_TARGET_DATABASE=demo_db
   DEMO_SEED_CONFIRM_DATABASE=demo_db
   DEMO_MODE=true
   DEMO_ALLOWED_EMAIL=tester@example.com
   PUBLIC_REGISTRATION_ENABLED=false
   REGISTRATION_REQUIRE_ADMIN_APPROVAL=true
   ADMIN_EMAIL=tester@example.com
   ADMIN_PASSWORD=<private-generated-password-at-least-20-characters>
   TOTP_ENCRYPTION_KEY=<64-hex-characters-from-32-random-bytes>
   ```

   `DEMO_TARGET_NEON_HOST`, `DEMO_TARGET_DATABASE`, and `DEMO_SEED_CONFIRM_DATABASE` are explicit safety checks used by the local migration/seed command. Use the database name and exact direct hostname from the dedicated Neon project. Never commit or share this file. `.env.*` is ignored by Git other than `.env.example`.

4. Generate `ADMIN_PASSWORD` with a password manager or cryptographically secure generator. Keep it private and share it only with the intended tester using a private channel. The seeded admin password is not a Vercel runtime variable.
5. Generate `TOTP_ENCRYPTION_KEY` from exactly 32 cryptographically random bytes, encoded as 64 hexadecimal characters. Keep it private. This key is required even if the tester does not enroll two-factor authentication.
6. With the dedicated Neon values loaded into `.env.neon-demo`, run:

   ```powershell
   node scripts/migrate-neon-demo.mjs
   ```

   This checks that both URLs target the same Neon database, the direct URL is not pooled, both typed confirmation values match, demo mode is enabled, registration is off, and the seeded admin email matches the allowlist. It then runs `prisma migrate deploy` and the fictional demo seed. Review the target project and values before running it: this command writes schema and sample rows to that Neon database. It does not run automatically during Vercel builds.

The seed contains fictional branch, agency, customer, supplier, employee, network, SIM, package, and stock records. It does not copy the local database. Never upload records, dumps, or backups from the real company database.

Run the private Neon integration check after migration and seed:

```powershell
node scripts/verify-neon-demo.mjs
```

It verifies the migration count, fictional records, tester login, authenticated API access, no-store headers, unauthorized email rejection, and disabled registration. Its temporary API server binds only to loopback.

## Vercel environment variables

Set these in **Vercel Project Settings → Environment Variables** for the deployment environment. Use the pooled URL from the dedicated demo Neon project for `DATABASE_URL`.

| Variable | Scope | Value/purpose |
| --- | --- | --- |
| `DATABASE_URL` | Private runtime | Dedicated Neon pooled PostgreSQL connection URL |
| `DEMO_MODE` | Private runtime | `true`; enforces the tester email and demo restrictions on the server |
| `DEMO_ALLOWED_EMAIL` | Private runtime | `tester@example.com` |
| `PUBLIC_REGISTRATION_ENABLED` | Private runtime | `false`; the backend also disables registration whenever demo mode is on |
| `REGISTRATION_REQUIRE_ADMIN_APPROVAL` | Private runtime | `true` |
| `TOTP_ENCRYPTION_KEY` | Private runtime | 64-character hex key generated from 32 random bytes |
| `DATABASE_POOL_MAX` | Private runtime, optional | Defaults to `2` on Vercel; keep low for serverless instances |
| `VITE_DEMO_MODE` | Frontend build, public flag only | `true`; hides registration and filesystem backup UI in this build |
| `VITE_PUBLIC_REGISTRATION_ENABLED` | Frontend build, public flag only | `false` |

Do not set `DATABASE_URL_UNPOOLED`, `ADMIN_PASSWORD`, or any password/token/key as a `VITE_*` variable. `DATABASE_URL_UNPOOLED` is used only by the local migration command. Vercel supplies runtime indicators such as `VERCEL` and `NODE_ENV`; no `PORT` or persistent server setting is required. `FRONTEND_ORIGIN` is optional and only needed if separately hosted origins are introduced; same-origin Service routing does not require CORS.

After changing either `VITE_*` variable, redeploy so Vite rebuilds the frontend. Set the variables before the first deployment to avoid briefly serving a registration-enabled build. The frontend flag controls presentation only; the backend is the authority for registration and allowlist checks.

## Deploy

1. Confirm the dedicated Neon database has the migrations and fictional seed from the prior section.
2. Set Vercel's project framework to **Services**, and confirm the project is building from the repository root so it can read `vercel.json`.
3. Add the runtime and frontend build variables listed above. Keep the Neon URL and TOTP key private; only `VITE_DEMO_MODE` and `VITE_PUBLIC_REGISTRATION_ENABLED` are public build flags.
4. Deploy through the Vercel dashboard or CLI only after you choose to do so. This preparation did not push code or deploy anything.
5. Open `/api/v1/health`, then test login as `tester@example.com`, a different email rejection, registration rejection, and an authenticated `/api/v1/me` request. Use a private password-sharing channel for the tester credentials.
6. End the demo by removing/disabling the deployment and deleting the dedicated Neon project when the sample data is no longer needed.

## Local and serverless behavior

- Local Express development still runs on `127.0.0.1` and the existing Vite proxy remains available. The regular local app retains its registration functionality.
- Hosted sessions, login challenges, and authentication rate limits are stored in PostgreSQL so separate function instances share them. Challenge tokens are stored as hashes. Existing RBAC, accounting transactions, audit events, password checks, and TOTP protections remain in place.
- The runtime uses the Neon pooled URL and a small reusable PostgreSQL pool. Prisma CLI migrations use `DATABASE_URL_UNPOOLED`, because schema migrations need a direct connection rather than Neon transaction pooling.
- Authenticated API responses send `Cache-Control: no-store, private` and Vercel CDN no-store headers. The Express app is exported as a function handler; it does not depend on a long-running process in Vercel.
- Filesystem database backup endpoints are unavailable in hosted/demo mode. Local backup behavior remains for local use.
- No service bindings are configured. The frontend makes same-origin relative requests through `/api/v1`.

## Verification and remaining blockers

Prisma validation/generation, lint, build, isolated local demo verification, and the dedicated Neon migration/seed/API verification have completed. Actual Services routing still requires configuring the Vercel project and deploying it; no deployment has been performed.

Vercel Services are a beta on all plans. Each service runs as Vercel Functions and uses the plan's function quotas; high traffic or usage beyond included limits can incur charges. Neon has its own plan quotas. Choose a no-cost Neon option and stay within the Vercel plan's included usage; no paid service has been enabled here. The beta may carry platform limitations and can change as Vercel updates it.
