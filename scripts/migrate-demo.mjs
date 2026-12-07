import dotenv from 'dotenv';
import { spawnSync } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';

dotenv.config({ path: '.env.demo', override: true });
const url = new URL(process.env.DATABASE_URL ?? '');
if (!decodeURIComponent(url.pathname.slice(1)).startsWith('m2u_topup_demo_'))
  throw new Error('Refusing to migrate: DATABASE_URL is not an isolated m2u_topup_demo_* database.');
const testerEmail = process.env.DEMO_ALLOWED_EMAIL?.trim().toLowerCase();
if (!testerEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(testerEmail))
  throw new Error('Set DEMO_ALLOWED_EMAIL in .env.demo first.');

// The tester is the only demo account; use the generated private password.
const text = await readFile('.env.demo', 'utf8');
const updated = text
  .replace(/^DEMO_ALLOWED_EMAIL=.*$/m, `DEMO_ALLOWED_EMAIL=${testerEmail}`)
  .replace(/^ADMIN_EMAIL=.*$/m, `ADMIN_EMAIL=${testerEmail}`)
  .replace(/^DEMO_MODE=.*$/m, 'DEMO_MODE=true');
await writeFile('.env.demo', updated, { mode: 0o600 });
process.env.DEMO_MODE = 'true';
process.env.ADMIN_EMAIL = testerEmail;

const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
for (const args of [
  ['run', 'db:migrate:deploy', '--workspace', 'backend'],
  ['run', 'db:seed', '--workspace', 'backend'],
]) {
  const result = spawnSync(npm, args, { stdio: 'inherit', env: process.env, shell: process.platform === 'win32' });
  if (result.status !== 0) throw new Error('Demo migration or seed failed. The active database was not targeted.');
}
console.log('Demo migrations and fictional seed completed. The demo password remains in private .env.demo.');
