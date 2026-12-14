import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { fileURLToPath, URL } from 'node:url';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import console from 'node:console';
import dotenv from 'dotenv';
import pg from 'pg';
import sharp from 'sharp';
import { defaultDisplayPreferences } from '../frontend/src/i18n/display-format.js';
import { verifySecurityAndRegistration } from './security-settings-qa.mjs';

const { fetch } = globalThis;

dotenv.config({ path: fileURLToPath(new URL('../.env', import.meta.url)) });
const source = new URL(process.env.DATABASE_URL);
assert.ok(['postgresql:', 'postgres:'].includes(source.protocol) &&
  ['127.0.0.1', 'localhost', '[::1]'].includes(source.hostname), 'QA requires local PostgreSQL');
source.search = '';
source.hash = '';
const name = `m2u_settings_qa_${randomUUID().replaceAll('-', '')}`;
const maintenanceUrl = new URL(source);
maintenanceUrl.pathname = '/postgres';
source.pathname = `/${name}`;
const maintenance = new pg.Client({ connectionString: maintenanceUrl.href });
const db = new pg.Client({ connectionString: source.href });
let server;
let created = false;
let connected = false;
let backupDirectory;
let restoredDatabase;
try {
  await maintenance.connect();
  await maintenance.query(`CREATE DATABASE "${name}"`);
  created = true;
  Object.assign(process.env, {
    DATABASE_URL: source.href,
    DATABASE_URL_UNPOOLED: source.href,
    DEMO_MODE: 'false',
    PUBLIC_REGISTRATION_ENABLED: 'true',
    REGISTRATION_REQUIRE_ADMIN_APPROVAL: 'false',
    EMAIL_OTP_HMAC_KEY: randomBytes(32).toString('hex'),
    NODE_ENV: 'test',
    VERCEL: '',
  });
  backupDirectory = await mkdtemp(join(tmpdir(), 'm2u-settings-backups-'));
  process.env.BACKUP_DIR = backupDirectory;
  const backend = fileURLToPath(new URL('../backend/', import.meta.url));
  const prismaCli = fileURLToPath(import.meta.resolve('prisma/build/index.js'));
  execFileSync(process.execPath, [prismaCli, 'migrate', 'deploy', '--config', 'prisma7.config.ts'], {
    cwd: backend,
    stdio: 'inherit',
  });
  await db.connect();
  connected = true;
  const { businessRouter, passwordHash } = await import('../backend/src/business.js');
  const { createApp } = await import('../backend/src/create-app.js');
  server = createApp(businessRouter()).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}/api/v1`;

  async function session(role) {
    const id = randomUUID();
    const email = `${id}@example.test`;
    const token = randomBytes(32).toString('hex');
    const password = randomBytes(20).toString('hex');
    await db.query('INSERT INTO "User" (id, name, email, "passwordHash", role, permissions, "permissionsConfigured", "emailVerifiedAt", "updatedAt") VALUES ($1, $2, $3, $4, $5, $6, true, now(), now())',
      [id, 'QA fixture', email, passwordHash(password), role, ['system-settings']]);
    await db.query('INSERT INTO "Session" (id, "userId", "tokenHash", "expiresAt", "updatedAt") VALUES ($1, $2, $3, now() + interval \'1 hour\', now())',
      [randomUUID(), id, createHash('sha256').update(token).digest('hex')]);
    return { id, email, token, password };
  }

  async function request(path, status, token, body, method = body === undefined ? 'GET' : 'PATCH') {
    const response = await fetch(`${base}/${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    assert.equal(response.status, status, `${path} returned ${response.status}, expected ${status}`);
    return response.json();
  }

  const admin = await session('ADMIN');
  const staff = await session('MANAGER');
  const settings = 'system-settings';
  await request('system-information', 401);
  await request('system-information', 403, staff.token);
  await request(settings, 401);
  await request(settings, 401, null, { companyName: 'Unauthorized' });
  await request(settings, 403, staff.token);
  await request(settings, 403, staff.token, { companyName: 'Unauthorized' });
  const initial = await request(settings, 200, admin.token);
  assert.equal(initial.email, '');
  assert.deepEqual(await request('display-preferences', 200), defaultDisplayPreferences);

  const company = {
    systemName: 'QA Top-Up',
    companyName: 'شرکت آزمایشی',
    email: 'settings@example.test',
    phone: '+93700123456',
    address: 'QA address',
    website: 'https://example.test',
  };
  for (const format of ['png', 'jpeg', 'webp']) {
    const image = await sharp(randomBytes(192 * 192 * 3), {
      raw: { width: 192, height: 192, channels: 3 },
    })
      .toFormat(format).toBuffer();
    if (format === 'png') assert.ok(image.length > 64 * 1024);
    const logo = `data:image/${format};base64,${image.toString('base64')}`;
    const saved = await request(settings, 200, admin.token, { ...company, logo });
    assert.match(saved.logo, new RegExp(`^data:image/${format};base64,`));
    assert.deepEqual(await request(settings, 200, admin.token), { ...saved, readOnly: false });
    assert.deepEqual(await request('branding', 200), {
      systemName: company.systemName,
      companyName: company.companyName,
      logo: saved.logo,
    });
    const { rows: [persisted] } = await db.query('SELECT * FROM "SystemSettings" WHERE id = 1');
    assert.equal(persisted.address, company.address);
    assert.equal(persisted.logoMime, `image/${format}`);
    assert.ok(persisted.logo.length > 0);
    await request(settings, 400, admin.token, {
      logo: `data:image/${format};base64,${image.subarray(0, Math.floor(image.length / 2)).toString('base64')}`,
    });
  }
  for (const body of [
    { systemName: '' }, { email: 'invalid' }, { phone: 'invalid' }, { id: 2 },
    { website: 'javascript:alert(1)' }, { website: 'https://user:secret@example.test' },
    { logo: 'data:image/png;base64,SGVsbG8=' },
    { logo: `data:image/png;base64,${Buffer.alloc(2 * 1024 * 1024 + 1).toString('base64')}` },
  ]) await request(settings, 400, admin.token, body);

  const removed = await request(settings, 200, admin.token, { logo: null });
  const { readOnly: initialReadOnly, ...initialSettings } = initial;
  assert.equal(initialReadOnly, false);
  assert.deepEqual(removed, { ...initialSettings, ...company, logo: null });

  const preferences = {
    defaultLanguage: 'fa-AF', timeZone: 'UTC', dateFormat: 'dmy', hourCycle: '12',
    numberFormat: 'locale', displayCurrency: 'USD', currencyDisplay: 'symbol',
    decimalFormat: 'trim', thousandsSeparator: false,
  };
  await request(settings, 403, staff.token, preferences);
  await request(settings, 401, null, preferences);
  for (const body of [
    { defaultLanguage: 'fr' }, { timeZone: '+01:00' }, { timeZone: 'Invalid/Zone' },
    { dateFormat: 'custom' }, { hourCycle: 12 }, { numberFormat: 'anything' },
    { displayCurrency: 'EUR' }, { currencyDisplay: 'none' },
    { decimalFormat: 'round' }, { thousandsSeparator: 'false' },
    { ...preferences, displayCurrency: 'EUR' },
  ]) await request(settings, 400, admin.token, body);
  assert.deepEqual(await request('display-preferences', 200), defaultDisplayPreferences);
  const updated = await request(settings, 200, admin.token, preferences);
  assert.deepEqual(updated, { ...removed, ...preferences });
  assert.deepEqual(await request(settings, 200, admin.token), { ...updated, readOnly: false });
  assert.deepEqual(await request('display-preferences', 200), preferences);
  const { rows: [persisted] } = await db.query('SELECT * FROM "SystemSettings" WHERE id = 1');
  assert.deepEqual(Object.fromEntries(Object.keys(preferences).map((key) => [key, persisted[key]])), preferences);
  assert.deepEqual(await request('branding', 200), {
    systemName: company.systemName, companyName: company.companyName, logo: null,
  });

  process.env.DEMO_MODE = 'true';
  process.env.DEMO_ALLOWED_EMAIL = admin.email;
  assert.equal((await request(settings, 200, admin.token)).readOnly, true);
  await request(settings, 403, admin.token, { companyName: 'Demo write' });
  await request(settings, 403, admin.token, { displayCurrency: 'AFN' });
  const { rows } = await db.query('SELECT "actorId", reference FROM "AuditLog" WHERE action = $1', ['UPDATE_SYSTEM_SETTINGS']);
  assert.equal(rows.length, 5);
  assert.ok(rows.every((row) => row.actorId === admin.id && !row.reference.includes(company.email)));
  assert.ok(rows.some((row) => row.reference === Object.keys(preferences).sort().join(',')));
  const info = await request('system-information', 200, admin.token);
  assert.deepEqual([info.version, info.environment, info.backend, info.database], ['1.0.0', 'hosted-demo', 'healthy', 'connected']);
  assert.ok(info.lastSettingsUpdate);
  assert.equal(info.capabilities.automaticScheduling, false);
  assert.equal(info.capabilities.databaseBackups, false);
  assert.deepEqual(Object.keys(info).sort(), ['backend', 'capabilities', 'database', 'environment', 'lastSettingsUpdate', 'version'].sort());
  await request('backups', 404, admin.token);
  process.env.DEMO_MODE = 'false';
  const backup = await request('backups', 201, admin.token, {}, 'POST');
  assert.ok(backup.id);
  assert.ok((await request('backups', 200, admin.token)).backups.some((item) => item.id === backup.id));
  const anonymousDownload = await fetch(`${base}/backups/${backup.id}/download`);
  assert.equal(anonymousDownload.status, 401);
  const file = await fetch(`${base}/backups/${backup.id}/download`, { headers: { Authorization: `Bearer ${admin.token}` } });
  assert.equal(file.status, 200);
  assert.ok(Number(file.headers.get('content-length')) > 0);
  await request('backups', 403, staff.token);
  await request(`backups/${backup.id}/restore`, 400, admin.token, {
    confirmation: 'no', password: admin.password,
  }, 'POST');
  const restore = await request(`backups/${backup.id}/restore`, 201, admin.token, {
    confirmation: 'RESTORE TO NEW DATABASE', password: admin.password,
  }, 'POST');
  restoredDatabase = restore.database;
  assert.match(restoredDatabase, /^m2u_restore_[0-9a-f]{20}$/);
  assert.notEqual(restoredDatabase, name);
  assert.equal((await db.query('SELECT 1 FROM pg_database WHERE datname = $1', [restoredDatabase])).rowCount, 1);
  assert.equal((await db.query('SELECT 1 FROM "AuditLog" WHERE action = $1', ['RESTORE_DATABASE_BACKUP_TO_NEW_DATABASE'])).rowCount, 1);
  await verifySecurityAndRegistration({ db, request, session, admin, staff });
  console.log('Phase 6 QA passed: isolated migration, system information privacy/RBAC, local backup history/download, hosted-demo restrictions, reauthenticated isolated restore, settings validation and audit.');
} finally {
  if (server) {
    server.close();
    await once(server, 'close');
  }
  if (connected) await db.end();
  if (restoredDatabase) await maintenance.query(`DROP DATABASE "${restoredDatabase}" WITH (FORCE)`);
  if (created) await maintenance.query(`DROP DATABASE "${name}" WITH (FORCE)`);
  if (backupDirectory) await rm(backupDirectory, { recursive: true, force: true });
  await maintenance.end();
}
