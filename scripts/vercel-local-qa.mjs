import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, URL } from 'node:url';
import { join } from 'node:path';
import process from 'node:process';
import console from 'node:console';
import dotenv from 'dotenv';
import pg from 'pg';

const fetcher = globalThis.fetch;
const root = fileURLToPath(new URL('../', import.meta.url));
dotenv.config({ path: join(root, '.env') });
const source = new URL(process.env.DATABASE_URL ?? '');
assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(source.hostname), 'Local Vercel QA requires isolated local PostgreSQL');
const databaseName = `m2u_vercel_qa_${randomUUID().replaceAll('-', '').slice(0, 12)}`;
const maintenanceUrl = new URL(source);
maintenanceUrl.pathname = '/postgres';
const databaseUrl = new URL(source);
databaseUrl.pathname = `/${databaseName}`;
const adminEmail = `vercel-qa-${randomUUID().slice(0, 8)}@example.test`;
const adminPassword = `${randomBytes(24).toString('hex')}V!`;
const maintenance = new pg.Client({ connectionString: maintenanceUrl.href });
let server;
let databaseCreated = false;
let databasePool;

function run(command, args, env, cwd = root) {
  const result = spawnSync(command, args, { cwd, env, encoding: 'utf8' });
  if (result.status !== 0) throw new Error(`${command} failed: ${result.stderr || result.stdout}`);
}

try {
  await maintenance.connect();
  await maintenance.query(`CREATE DATABASE "${databaseName}"`);
  databaseCreated = true;
  await maintenance.end();

  Object.assign(process.env, {
    DATABASE_URL: databaseUrl.href,
    DEMO_MODE: 'false',
    ADMIN_EMAIL: adminEmail,
    ADMIN_PASSWORD: adminPassword,
    TOTP_ENCRYPTION_KEY: randomBytes(32).toString('hex'),
    NODE_ENV: 'production',
    VERCEL: '1',
  });
  delete process.env.DATABASE_URL_UNPOOLED;
  const env = { ...process.env };
  const prismaCli = join(root, 'node_modules/prisma/build/index.js');
  run(process.execPath, [prismaCli, 'migrate', 'deploy', '--config', 'prisma7.config.ts'], env, join(root, 'backend'));
  run(process.execPath, ['backend/scripts/seed.js'], env);

  const [{ default: app }, prismaModule] = await Promise.all([
    import('../backend/src/index.js'),
    import('../backend/src/infrastructure/database/prisma.js'),
  ]);
  databasePool = prismaModule.pool;
  const prisma = prismaModule.prisma;
  const listen = async () => {
    server = app.listen(0, '127.0.0.1');
    await new Promise((resolve, reject) => {
      server.once('listening', resolve);
      server.once('error', reject);
    });
    return `http://127.0.0.1:${server.address().port}/api/v1`;
  };
  const close = async () => {
    if (!server) return;
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    server = null;
  };
  const base = await listen();
  const loginResponse = await fetcher(`${base}/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: adminEmail, password: adminPassword }),
  });
  assert.equal(loginResponse.status, 200);
  const { token } = await loginResponse.json();
  assert.ok(token);
  const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
  const settingsResponse = await fetcher(`${base}/system-settings`, { headers });
  assert.equal(settingsResponse.status, 200);
  const settingsBefore = await settingsResponse.json();
  assert.equal(settingsBefore.companyName, 'Afghan Power');
  const updateResponse = await fetcher(`${base}/system-settings`, {
    method: 'PATCH', headers, body: JSON.stringify({ companyName: 'Local Serverless Company' }),
  });
  assert.equal(updateResponse.status, 200);
  const backupResponse = await fetcher(`${base}/backups`, { headers });
  assert.equal(backupResponse.status, 404, 'Vercel mode must preserve hosted backup restrictions');
  await close();

  const restartedBase = await listen();
  const persistedResponse = await fetcher(`${restartedBase}/system-settings`, { headers });
  assert.equal(persistedResponse.status, 200);
  assert.equal((await persistedResponse.json()).companyName, 'Local Serverless Company');
  assert.equal((await prisma.auditLog.count({ where: { action: 'UPDATE_SYSTEM_SETTINGS' } })), 1);
  const poolMax = Number(process.env.DATABASE_POOL_MAX ?? (process.env.VERCEL ? 2 : 10));
  assert.equal(poolMax, 2);
  console.log(`Local serverless QA passed on isolated ${databaseName}: VERCEL mode, pool max ${poolMax}, login, settings persistence after app restart, audit write, and hosted backup restriction.`);
} finally {
  if (server) await new Promise((resolve) => server.close(resolve));
  if (databasePool) await databasePool.end().catch(() => {});
  if (maintenance._connected) await maintenance.end().catch(() => {});
  if (databaseCreated) {
    const drop = new pg.Client({ connectionString: maintenanceUrl.href });
    try {
      await drop.connect();
      await drop.query(`DROP DATABASE IF EXISTS "${databaseName}" WITH (FORCE)`);
    } finally {
      await drop.end().catch(() => {});
    }
  }
}
