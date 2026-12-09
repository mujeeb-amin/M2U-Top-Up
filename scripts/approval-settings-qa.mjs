import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { createRequire } from 'node:module';
import { fileURLToPath, URL } from 'node:url';
import { join } from 'node:path';
import { existsSync, readdirSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright';



import dotenv from 'dotenv';
import process from 'node:process';
import console from 'node:console';
const fetch = globalThis.fetch;

dotenv.config({ path: fileURLToPath(new URL('../.env', import.meta.url)) });
const root = fileURLToPath(new URL('../', import.meta.url));
const { Client } = createRequire(import.meta.url)('pg');
const source = new URL(process.env.DATABASE_URL);
const name = `m2u_policy_qa_${randomUUID().slice(0, 8)}`;
const maintenanceUrl = new URL(source); maintenanceUrl.pathname = '/postgres';
const qaUrl = new URL(source); qaUrl.pathname = `/${name}`;
const email = `admin-${randomUUID().slice(0, 8)}@stock-qa.test`;
const password = `${randomBytes(22).toString('hex')}Qa!`;
const env = { ...process.env, DATABASE_URL: qaUrl.toString(), ADMIN_EMAIL: email, ADMIN_PASSWORD: password, PORT: '4015', FRONTEND_ORIGIN: 'http://127.0.0.1:5182', TOTP_ENCRYPTION_KEY: randomBytes(32).toString('hex') };
const run = (command, args) => {
  const result = spawnSync(command, args, { cwd: root, env, stdio: 'inherit' });
  if (result.status !== 0) throw new Error(`${command} failed: ${result.status}`);
};
let api; let vite; let browser; let db; const maintenance = new Client({ connectionString: maintenanceUrl.toString() });
try {
  await maintenance.connect();
  await maintenance.query(`CREATE DATABASE "${name}"`);
  await maintenance.end();
  run('cmd.exe', ['/d', '/s', '/c', 'npm.cmd exec --workspace backend -- prisma migrate deploy --config prisma7.config.ts']);
  run(process.execPath, ['backend/scripts/seed.js']);
  api = spawn(process.execPath, ['backend/src/server.js'], { cwd: root, env, stdio: 'ignore' });
  const base = 'http://127.0.0.1:4015/api/v1';
  let ready = false;
  for (let attempt = 0; attempt < 100; attempt++) {
    try { if ((await fetch(`${base}/health`)).ok) { ready = true; break; } } catch { /* API is starting */ }
    if (api.exitCode !== null) throw Error('Isolated API exited during startup');
    await delay(100);
  }
  assert.equal(ready, true);
  db = new Client({ connectionString: qaUrl.toString() }); await db.connect();
  const migration = await db.query('SELECT count(*)::int AS count FROM "_prisma_migrations" WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL');
  const migrationCount = readdirSync(join(root, 'backend/prisma/migrations'), { withFileTypes: true }).filter((entry) => entry.isDirectory()).length;
  assert.equal(migration.rows[0].count, migrationCount);
  const request = async (method, path, body, token, expected = 200) => {
    const response = await fetch(`${base}/${path}`, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
    const data = await response.json();
    assert.equal(response.status, expected, `${method} ${path}: ${JSON.stringify(data)}`);
    return data;
  };
  const admin = (await request('POST', 'login', { email, password })).token;

  const tag = randomUUID().slice(0, 8);
  const managerPassword = `${tag}Manager!123`;
  const managerUser = await request('POST', 'users', { name: 'Policy manager', email: `${tag}@manager.test`, password: managerPassword, role: 'MANAGER' }, admin, 201);
  const manager = (await request('POST', 'login', { email: managerUser.email, password: managerPassword })).token;
  const accountantPassword = `${tag}Accountant!123`;
  const accountantUser = await request('POST', 'users', { name: 'Policy accountant', email: `${tag}@accountant.test`, password: accountantPassword, role: 'ACCOUNTANT' }, admin, 201);
  const accountant = (await request('POST', 'login', { email: accountantUser.email, password: accountantPassword })).token;
  const policy = (kind, currency = 'AFN') => ({ kind, currency, enabled: true, threshold: '100.25', approverRoles: ['MANAGER'], password, reason: 'Synthetic configurable policy' });
  const readPolicy = (kind, currency = 'AFN') => request('GET', `approval-policy?kind=${kind}&currency=${currency}`, null, admin);
  await request('PUT', 'approval-policy', { enabled: true, threshold: '50', approverRoles: ['MANAGER'], password, reason: 'QA inherited default' }, admin);
  assert.equal((await readPolicy('CAPITAL')).inheritedFrom, 'FINANCE');
  assert.equal((await readPolicy('CAPITAL')).threshold, '5000');
  await request('PUT', 'approval-policy', { ...policy('FX'), threshold: '10' }, admin);
  assert.equal((await readPolicy('FX_AFN')).inheritedFrom, 'FINANCE:FX:AFN');
  const regular = ['PURCHASE', 'SALE', 'TRANSFER', 'ALLOCATION', 'FX_AFN', 'CAPITAL', 'DRAW', 'EXPENSE', 'COMMISSION', 'COMMISSION_PAYOUT', 'CUSTOMER_PAYMENT', 'SUPPLIER_PAYMENT', 'CUSTOMER_ADVANCE', 'SUPPLIER_ADVANCE', 'SALARY_ACCRUAL', 'SALARY_PAYMENT', 'EMPLOYEE_ADVANCE'];
  for (const kind of regular) {
    await request('PUT', 'approval-policy', policy(kind), admin);
    assert.equal((await readPolicy(kind)).threshold, '10025');
    await request('PUT', 'approval-policy', { ...policy(kind), threshold: null }, admin);
    assert.equal((await readPolicy(kind)).threshold, null);
  }
  for (const kind of ['CAPITAL', 'DRAW', 'EXPENSE', 'FX_USD']) {
    await request('PUT', 'approval-policy', policy(kind, 'USD'), admin);
    assert.equal((await readPolicy(kind, 'USD')).threshold, '10025');
  }
  assert.equal((await readPolicy('FX_USD', 'USD')).id, 'FINANCE:FX_USD:USD');
  const sensitive = ['STOCK_ADJUSTMENT', ...['PURCHASE', 'TRANSFER', 'STOCK_ADJUSTMENT', 'CAPITAL', 'DRAW', 'EXPENSE', 'COMMISSION', 'COMMISSION_PAYOUT', 'CUSTOMER_PAYMENT', 'SUPPLIER_PAYMENT', 'CUSTOMER_ADVANCE', 'SUPPLIER_ADVANCE', 'SALARY_ACCRUAL', 'SALARY_PAYMENT', 'EMPLOYEE_ADVANCE'].map((kind) => `REVERSAL_${kind}`)];
  for (const kind of sensitive) {
    const input = { ...policy(kind), threshold: null };
    await request('PUT', 'approval-policy', input, admin);
    await request('PUT', 'approval-policy', { ...input, enabled: false }, admin, 400);
    await request('PUT', 'approval-policy', { ...input, threshold: '1' }, admin, 400);
    assert.equal((await readPolicy(kind)).enabled, true);
    if (['REVERSAL_CAPITAL', 'REVERSAL_DRAW', 'REVERSAL_EXPENSE'].includes(kind)) {
      await request('PUT', 'approval-policy', { ...input, currency: 'USD' }, admin);
      assert.equal((await readPolicy(kind, 'USD')).enabled, true);
    }
  }
  await request('PUT', 'approval-policy', { ...policy('STOCK_ADJUSTMENT'), threshold: null, approverRoles: ['ADMIN'] }, admin, 400);
  for (const input of [
    { ...policy('EXPENSE'), enabled: 'true' },
    { ...policy('EXPENSE'), threshold: '-1' },
    { ...policy('EXPENSE'), threshold: '1.001' },
    { ...policy('EXPENSE'), approverRoles: [] },
    { ...policy('EXPENSE'), approverRoles: ['MANAGER', 'MANAGER'] },
    { ...policy('EXPENSE'), approverRoles: ['SALES'] },
    { ...policy('PURCHASE', 'USD') },
    { ...policy('FX_USD', 'AFN') },
    { ...policy('UNKNOWN') },
    { ...policy('EXPENSE'), reason: ' ' },
  ]) await request('PUT', 'approval-policy', input, admin, 400);
  await request('PUT', 'approval-policy', policy('EXPENSE'), manager, 403);
  await request('PUT', 'approval-policy', policy('EXPENSE'), accountant, 403);
  await request('PUT', 'approval-policy', { ...policy('EXPENSE'), password: 'Wrong password' }, admin, 401);
  // Existing requests keep their approver-role snapshot even if policy is disabled.
  await request('PUT', 'approval-policy', { ...policy('CAPITAL'), enabled: false }, admin);
  await request('POST', 'finance', { kind: 'CAPITAL', currency: 'AFN', amount: '1000', reference: `CAP-${tag}`, note: 'QA funding' }, admin, 201);
  await request('PUT', 'approval-policy', { ...policy('EXPENSE'), threshold: '100' }, admin);
  const pending = await request('POST', 'finance', { kind: 'EXPENSE', currency: 'AFN', amount: '150', reference: `EXP-${tag}`, note: 'Pending policy snapshot test' }, admin, 202);
  const before = await db.query('SELECT count(*)::int AS n FROM "Journal"');
  await request('PUT', 'approval-policy', { ...policy('EXPENSE'), enabled: false, approverRoles: ['ACCOUNTANT'] }, admin);
  assert.deepEqual((await db.query('SELECT "approverRoles", status FROM "ApprovalRequest" WHERE id=$1', [pending.id])).rows[0], { approverRoles: ['MANAGER'], status: 'PENDING' });
  assert.equal((await db.query('SELECT count(*)::int AS n FROM "Journal"')).rows[0].n, before.rows[0].n);
  await request('POST', `approvals/${pending.id}/approve`, { reason: 'Changed role cannot approve old request' }, accountant, 403);
  await request('POST', `approvals/${pending.id}/approve`, { reason: 'Original independent approver' }, manager);
  await request('POST', `approvals/${pending.id}/approve`, { reason: 'Duplicate' }, manager, 409);
  const audit = await db.query('SELECT reference FROM "AuditLog" WHERE action=$1 ORDER BY "createdAt" DESC LIMIT 1', ['APPROVAL_POLICY_CHANGED']);
  assert.equal(JSON.parse(audit.rows[0].reference).previous.enabled, true);
  // Actual browser form submission against this isolated API.
  vite = spawn(process.execPath, [join(root, 'node_modules/vite/bin/vite.js'), '--host', '127.0.0.1', '--port', '5182', '--strictPort'], { cwd: join(root, 'frontend'), env: { ...env, VITE_API_BASE_URL: base }, stdio: 'ignore' });
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch('http://127.0.0.1:5182')).ok) break; } catch { /* Waiting for the isolated web server. */ }
    if (vite.exitCode !== null) throw Error('QA web server exited');
    await delay(100);
  }
  const chrome = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
  browser = await chromium.launch({ headless: true, ...(existsSync(chrome) ? { executablePath: chrome } : {}) });
  const context = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  await context.tracing.start({ screenshots: true, snapshots: true, sources: true });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  try {
    await page.goto('http://127.0.0.1:5182');
    await page.locator('input[name="email"]').fill(email);
    await page.locator('input[name="password"]').fill(password);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await page.locator('.hero').waitFor();
    await page.locator('aside nav button[title="Approval Settings"]').click();
    await page.getByRole('heading', { name: 'Approval Settings', exact: true }).waitFor();
    await page.getByLabel('Policy type', { exact: true }).selectOption('EXPENSE');
    await page.locator('input[name="threshold"]').waitFor();
    await page.getByLabel('Require approval', { exact: true }).check();
    await page.locator('input[name="threshold"]').fill('12.34');
    await page.getByLabel('Administrator', { exact: true }).uncheck();
    await page.getByLabel('Manager', { exact: true }).check();
    await page.getByLabel('Accountant', { exact: true }).uncheck();
    await page.getByLabel('Reason', { exact: true }).fill('Browser-configured approval threshold');
    await page.locator('input[name="password"]').fill(password);
    const saved = page.waitForResponse((response) => response.request().method() === 'PUT' && response.url().includes('/approval-policy'));
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    assert.equal((await saved).status(), 200);
    assert.equal((await readPolicy('EXPENSE')).threshold, '1234');
    await page.getByLabel('Policy type', { exact: true }).selectOption('STOCK_ADJUSTMENT');
    await page.getByText('Independent approval is required for every request.', { exact: false }).waitFor();
    assert.equal(await page.getByLabel('Require approval', { exact: true }).isDisabled(), true);
    assert.equal(await page.locator('input[name="threshold"]').count(), 0);
    assert.equal(await page.locator('input[name="approverRoles"]').count(), 1);
    await page.getByLabel('Reason', { exact: true }).fill('Browser mandatory stock policy');
    await page.locator('input[name="password"]').fill(password);
    const stockSaved = page.waitForResponse((response) => response.request().method() === 'PUT' && response.url().includes('/approval-policy'));
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    assert.equal((await stockSaved).status(), 200);
    assert.deepEqual((await readPolicy('STOCK_ADJUSTMENT')).approverRoles, ['MANAGER']);
    await page.getByLabel('Policy type', { exact: true }).selectOption('FX_USD');
    await page.getByLabel('Currency', { exact: true }).locator('option[value="USD"]').waitFor({ state: 'attached' });
    assert.equal(await page.getByLabel('Currency', { exact: true }).inputValue(), 'USD');
    await page.getByLabel('Policy type', { exact: true }).selectOption('REVERSAL_EXPENSE');
    await page.getByLabel('Currency', { exact: true }).selectOption('USD');
    assert.equal(await page.getByLabel('Require approval', { exact: true }).isDisabled(), true);
    assert.equal(await page.locator('input[name="threshold"]').count(), 0);
    await page.getByLabel('Reason', { exact: true }).fill('Browser mandatory reversal policy');
    await page.locator('input[name="password"]').fill(password);
    const reversalSaved = page.waitForResponse((response) => response.request().method() === 'PUT' && response.url().includes('/approval-policy'));
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    assert.equal((await reversalSaved).status(), 200);
    assert.equal((await readPolicy('REVERSAL_EXPENSE', 'USD')).enabled, true);
    for (const [index, dir] of [[1, 'rtl'], [2, 'rtl'], [0, 'ltr']]) {
      await page.locator('.language-trigger').click();
      await page.getByRole('menuitemradio').nth(index).click();
      assert.equal(await page.locator('html').getAttribute('dir'), dir);
    }
    await page.getByRole('button', { name: 'Theme', exact: true }).click();
    for (const width of [1366, 768, 390]) {
      await page.setViewportSize({ width, height: 900 });
      assert.ok(await page.evaluate(() => globalThis.document.documentElement.scrollWidth <= globalThis.document.documentElement.clientWidth + 1));
    }
    await page.setViewportSize({ width: 1366, height: 900 });
    await page.locator('aside nav button[title="Cash & Balances"]').click();
    assert.equal(await page.getByRole('dialog', { name: 'Approvals', exact: true }).count(), 0, 'leaving settings does not open approvals');
    await page.getByRole('button', { name: 'Sign out' }).click();
    await page.locator('input[name="email"]').waitFor();
    await page.locator('input[name="email"]').fill(managerUser.email);
    await page.locator('input[name="password"]').fill(managerPassword);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await page.locator('.hero').waitFor();
    assert.equal(await page.locator('aside nav button[title="Approval Settings"]').count(), 0);
    assert.deepEqual(errors, []);
  } catch (error) {
    await mkdir('qa-artifacts', { recursive: true });
    await page.screenshot({ path: 'qa-artifacts/approval-settings-failure.png', fullPage: true });
    await context.tracing.stop({ path: 'qa-artifacts/approval-settings-trace.zip' });
    await writeFile('qa-artifacts/approval-settings-log.txt', JSON.stringify({ error: String(error.stack), errors, dom: await page.locator('body').innerText() }, null, 2));
    throw error;
  }
  console.log(`Approval settings QA passed on isolated ${name}: operation/currency round trips, mandatory protection, validation, role authorization, credential checks, audit before/after, pending-request roles, browser save, navigation, 3 languages, RTL, theme and responsive layout.`);

} finally {
  if (api && api.exitCode === null) api.kill();
  if (vite && vite.exitCode === null) vite.kill();
  if (browser) await browser.close().catch(() => {});
  if (db) await db.end().catch(() => {});
  if (maintenance._connected) await maintenance.end().catch(() => {});
  const drop = new Client({ connectionString: maintenanceUrl.toString() });
  try { await drop.connect(); await drop.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`); } finally { await drop.end().catch(() => {}); }
}
