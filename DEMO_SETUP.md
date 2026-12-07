# Temporary remote demo (Cloudflare Quick Tunnel)

The demo uses a separate PostgreSQL database, a database role limited to that database, the Vite `/api` proxy, and a single allowed sign-in email. The Vite and API servers bind to loopback. Public registration is disabled in both the UI and API. The Quick Tunnel URL is public, so the demo email allowlist and its password are the application access gate.

## One-time isolated database setup

1. Create a private, git-ignored `.env.demo-admin` file with `DEMO_DATABASE_ADMIN_URL="postgresql://ADMIN_USER:ADMIN_PASSWORD@127.0.0.1:5432/postgres"`, replacing the placeholders with a local PostgreSQL administrator connection. The preparation command connects only to PostgreSQL's `postgres` maintenance database. Keep this file local; do not paste the URL into chat or commit it.
2. Run `node scripts/prepare-demo-db.mjs`. It creates a uniquely named `m2u_topup_demo_*` database and a generated PostgreSQL login with ownership only of that demo database, then writes the private, git-ignored `.env.demo` file. It refuses to overwrite an existing demo config/database.
3. In `.env.demo`, set `DEMO_ALLOWED_EMAIL` to the exact tester email. Keep the generated `ADMIN_PASSWORD` private. The seed command creates a fictional demo administrator with that email, so share the password with the tester through a private channel.
4. Apply migrations and seed fictional records:

   ```powershell
   node scripts/migrate-demo.mjs
   ```

## Verify locally before exposing the tunnel

Start the demo servers with `node scripts/start-demo.mjs` (the demo frontend uses `http://127.0.0.1:5174` by default to avoid colliding with a regular local Vite session). In a second PowerShell window, run:

```powershell
node scripts/verify-demo.mjs
```

This checks the proxied API health, successful tester login, rejected login for another email, and disabled registration. It prints only pass/fail results and never prints the password or session token. Do not continue if any check fails.

## Start and stop the temporary tunnel

Only after local verification passes, run:

```powershell
cloudflared tunnel --url http://127.0.0.1:5173
```

The command prints a `https://…trycloudflare.com` URL. Send that URL and the demo login through private channels to the intended tester. Stop the tunnel with Ctrl+C when testing ends, then stop the app with Ctrl+C. The temporary URL expires when the tunnel process stops. `.env.demo` and the demo database remain local for reuse or cleanup.

Use a new database for each demo period if you need fresh sample data. Never point `.env.demo` at the active database. No Cloudflare credentials are needed for a Quick Tunnel; the tester allowlist is enforced by the demo login API.
