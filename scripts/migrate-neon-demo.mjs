import dotenv from 'dotenv';
import { spawnSync } from 'node:child_process';

const loaded = dotenv.config({ path: '.env.neon-demo', override: true });
if (loaded.error) throw new Error('Create the private .env.neon-demo file first.');

const pooled = new URL(process.env.DATABASE_URL ?? '');
const direct = new URL(process.env.DATABASE_URL_UNPOOLED ?? '');
const pooledDatabase = decodeURIComponent(pooled.pathname.slice(1));
const directDatabase = decodeURIComponent(direct.pathname.slice(1));
const directHost = direct.hostname.toLowerCase();
const pooledHost = pooled.hostname.toLowerCase();
const baseHost = directHost.replace(/-pooler(?=\.)/, '');

if (!directHost.endsWith('.neon.tech') || directHost.includes('-pooler'))
  throw new Error('DATABASE_URL_UNPOOLED must be the direct URL for a dedicated Neon demo project.');
if (pooledDatabase !== directDatabase || baseHost !== pooledHost.replace(/-pooler(?=\.)/, ''))
  throw new Error('DATABASE_URL and DATABASE_URL_UNPOOLED must point to the same Neon database.');
if (process.env.DEMO_TARGET_DATABASE !== directDatabase || process.env.DEMO_SEED_CONFIRM_DATABASE !== directDatabase)
  throw new Error('Set both DEMO_TARGET_DATABASE and DEMO_SEED_CONFIRM_DATABASE to this dedicated demo database name.');
if (process.env.DEMO_TARGET_NEON_HOST !== directHost)
  throw new Error('Set DEMO_TARGET_NEON_HOST to the exact host from DATABASE_URL_UNPOOLED.');
if (String(process.env.DEMO_MODE).toLowerCase() !== 'true' || String(process.env.PUBLIC_REGISTRATION_ENABLED).toLowerCase() !== 'false')
  throw new Error('Require DEMO_MODE=true and PUBLIC_REGISTRATION_ENABLED=false.');
if (!process.env.DEMO_ALLOWED_EMAIL || process.env.ADMIN_EMAIL?.toLowerCase() !== process.env.DEMO_ALLOWED_EMAIL.toLowerCase())
  throw new Error('ADMIN_EMAIL must match DEMO_ALLOWED_EMAIL.');
if (!process.env.ADMIN_PASSWORD || process.env.ADMIN_PASSWORD.length < 20)
  throw new Error('Set a private ADMIN_PASSWORD with at least 20 characters in .env.neon-demo.');

const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
for (const args of [
  ['run', 'db:migrate:deploy', '--workspace', 'backend'],
  ['run', 'db:seed', '--workspace', 'backend'],
]) {
  const result = spawnSync(npm, args, { stdio: 'inherit', env: process.env, shell: process.platform === 'win32' });
  if (result.status !== 0) throw new Error('Neon demo migration or fictional seed failed.');
}
console.log('Dedicated Neon demo migrations and fictional seed completed.');
