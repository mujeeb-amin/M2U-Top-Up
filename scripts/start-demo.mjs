import dotenv from 'dotenv';
import { spawn } from 'node:child_process';
import { resolve } from 'node:path';

const demoEnvPath = resolve('.env.demo');
const loaded = dotenv.config({ path: demoEnvPath, override: true });
if (loaded.error) throw new Error('Create .env.demo first; see DEMO_SETUP.md.');

const databaseUrl = new URL(process.env.DATABASE_URL ?? '');
const databaseName = decodeURIComponent(databaseUrl.pathname.slice(1));
const testerEmail = process.env.DEMO_ALLOWED_EMAIL?.trim().toLowerCase();
if (!databaseName.startsWith('m2u_topup_demo_'))
  throw new Error('Refusing to start: DATABASE_URL must point to an isolated m2u_topup_demo_* database.');
if (!testerEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(testerEmail))
  throw new Error('Set DEMO_ALLOWED_EMAIL to the intended tester before starting the demo.');
if (String(process.env.PUBLIC_REGISTRATION_ENABLED).toLowerCase() !== 'false')
  throw new Error('Refusing to start: PUBLIC_REGISTRATION_ENABLED must be false.');
process.env.VITE_DEMO_MODE = 'true';
process.env.DEMO_PORT ??= '5174';

const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const children = [
  spawn(npm, ['run', 'dev', '--workspace', 'backend'], { stdio: 'inherit', env: process.env, shell: process.platform === 'win32' }),
  spawn(npm, ['run', 'dev', '--workspace', 'frontend', '--', '--mode', 'demo'], { stdio: 'inherit', env: process.env, shell: process.platform === 'win32' }),
];

function stop() {
  for (const child of children) if (!child.killed) child.kill();
}
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
for (const child of children) child.on('exit', (code) => {
  if (code && code !== 0) process.exitCode = code;
  stop();
});
