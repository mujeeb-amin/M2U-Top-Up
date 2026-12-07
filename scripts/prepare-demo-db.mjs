import dotenv from 'dotenv';
import pg from 'pg';
import { randomBytes } from 'node:crypto';
import { writeFile } from 'node:fs/promises';

dotenv.config({ path: '.env' });
dotenv.config({ path: '.env.demo-admin' });
const sourceUrl = process.env.DEMO_DATABASE_ADMIN_URL ?? process.env.DATABASE_URL;
if (!sourceUrl) throw new Error('Set DEMO_DATABASE_ADMIN_URL or configure DATABASE_URL in .env.');
if (await import('node:fs/promises').then(({ access }) => access('.env.demo').then(() => true, () => false)))
  throw new Error('.env.demo already exists; refusing to overwrite it.');

const suffix = `${new Date().toISOString().slice(0, 10).replaceAll('-', '')}_${randomBytes(4).toString('hex')}`;
const databaseName = `m2u_topup_demo_${suffix}`;
const roleName = `m2u_demo_${suffix}`;
const rolePassword = randomBytes(32).toString('base64url');
const quoteIdent = (value) => `"${value.replaceAll('"', '""')}"`;
const escapeLiteral = (value) => `'${value.replaceAll("'", "''")}'`;

// Use only the PostgreSQL maintenance database to create the isolated target.
// The configured application database itself is never opened or queried.
const adminUrl = new URL(sourceUrl);
adminUrl.pathname = '/postgres';
const client = new pg.Client({ connectionString: adminUrl.href });
let databaseCreated = false;
let roleCreated = false;
try {
  await client.connect();
  const existing = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [databaseName]);
  if (existing.rowCount) throw new Error('Generated demo database name already exists; rerun the command.');
  await client.query(`CREATE ROLE ${quoteIdent(roleName)} LOGIN PASSWORD ${escapeLiteral(rolePassword)} NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT`);
  roleCreated = true;
  await client.query(`CREATE DATABASE ${quoteIdent(databaseName)} OWNER ${quoteIdent(roleName)}`);
  databaseCreated = true;
  await client.query(`REVOKE CONNECT ON DATABASE ${quoteIdent(databaseName)} FROM PUBLIC`);
  await client.query(`GRANT CONNECT, TEMPORARY ON DATABASE ${quoteIdent(databaseName)} TO ${quoteIdent(roleName)}`);
} catch (error) {
  if (databaseCreated) await client.query(`DROP DATABASE ${quoteIdent(databaseName)}`).catch(() => {});
  if (roleCreated) await client.query(`DROP ROLE ${quoteIdent(roleName)}`).catch(() => {});
  if (error.code === '42501')
    throw new Error('The local PostgreSQL account cannot create a restricted demo role/database. No application database was modified.');
  throw error;
} finally {
  await client.end().catch(() => {});
}

const demoUrl = new URL(sourceUrl);
demoUrl.username = roleName;
demoUrl.password = rolePassword;
demoUrl.pathname = `/${databaseName}`;
const testerEmail = process.env.DEMO_ALLOWED_EMAIL?.trim().toLowerCase() ?? 'tester@example.com';
const envText = [
  '# Private demo-only environment. Do not commit or share this file.',
  `DATABASE_URL=${JSON.stringify(demoUrl.href)}`,
  'DEMO_MODE=true',
  `DEMO_ALLOWED_EMAIL=${testerEmail}`,
  'PUBLIC_REGISTRATION_ENABLED=false',
  'REGISTRATION_REQUIRE_ADMIN_APPROVAL=true',
  'ADMIN_EMAIL=demo-admin@example.invalid',
  `ADMIN_PASSWORD=${randomBytes(24).toString('base64url')}`,
  'PORT=4000',
  'FRONTEND_ORIGIN=http://localhost:5173',
  'DEMO_QUICK_TUNNEL=true',
  'VITE_PUBLIC_REGISTRATION_ENABLED=false',
  'VITE_DEMO_MODE=true',
  'VITE_API_BASE_URL=/api/v1',
  '',
].join('\n');
await writeFile('.env.demo', envText, { flag: 'wx', mode: 0o600 });
console.log(`Created isolated demo database ${databaseName} and its scoped login.`);
console.log('Private .env.demo created. Set DEMO_ALLOWED_EMAIL to the tester email and use that same email as ADMIN_EMAIL before migration/seed.');
