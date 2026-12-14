import { qaLogin, qaBrowserLogin } from './qa-email-otp.mjs';
import { qaFetch, assertQaDatabaseEnvironment } from './qa-loopback-http.mjs';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const root = fileURLToPath(new URL('../', import.meta.url));
if (existsSync(join(root, '.env'))) process.loadEnvFile(join(root, '.env'));
assertQaDatabaseEnvironment(process.env);
const prismaCli = join(root, 'node_modules', 'prisma', 'build', 'index.js');
if (!existsSync(prismaCli)) throw Error('Local Prisma CLI is missing; install the reviewed lockfile before running QA.');
if (!process.env.DATABASE_URL) throw Error('DATABASE_URL is required as a PostgreSQL admin connection.');
if (process.env.QA_DATABASE_NAME) throw Error('QA_DATABASE_NAME overrides are disabled; the harness always creates a fresh database.');
for (const [label, value] of [['DATABASE_URL', process.env.DATABASE_URL], ['DATABASE_URL_UNPOOLED', process.env.DATABASE_URL_UNPOOLED]]) {
  if (!value) continue;
  let parsed;
  try { parsed = new URL(value); } catch { throw Error(`${label} is invalid; refusing database QA.`); }
  const host = parsed.hostname.toLowerCase();
  if (!['localhost', '127.0.0.1', '::1'].includes(host) || host.includes('neon'))
    throw Error(`${label} must use loopback PostgreSQL; remote databases are blocked.`);
  if (/neon/i.test(`${parsed.hostname}${parsed.pathname}`)) throw Error(`${label} references Neon; refusing database QA.`);
}
const databaseName = `m2u_modal_qa_${randomUUID().replaceAll('-', '').slice(0, 12)}`;
if (!/^m2u_modal_qa_[a-f0-9]{12}$/.test(databaseName) || databaseName === 'm2u_topup') throw Error('Generated QA database name failed the isolation guard.');
const adminUrl = new URL(process.env.DATABASE_URL);
adminUrl.pathname = '/postgres';
if (!['localhost', '127.0.0.1', '::1'].includes(adminUrl.hostname.toLowerCase()) || adminUrl.pathname !== '/postgres') throw Error('Admin connection is not restricted to local PostgreSQL maintenance DB.');
const { Client } = await import('pg');
const admin = new Client({ connectionString: adminUrl.toString() });
await admin.connect();
const adminDb = await admin.query('SELECT current_database() AS name');
if (adminDb.rows[0]?.name !== 'postgres') throw Error('Admin session is not on postgres; refusing database QA.');
const collision = await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [databaseName]);
if (collision.rowCount) throw Error('Fresh QA database name already exists; refusing to reuse it.');
await admin.query(`CREATE DATABASE "${databaseName}"`);
await admin.end();
const databaseUrl = new URL(process.env.DATABASE_URL);
databaseUrl.pathname = `/${databaseName}`;
process.env.DATABASE_URL = databaseUrl.toString();
process.env.DATABASE_URL_UNPOOLED = databaseUrl.toString();
const isolatedCheck = new Client({ connectionString: databaseUrl.toString() });
await isolatedCheck.connect();
const connectedDatabase = await isolatedCheck.query('SELECT current_database() AS name');
await isolatedCheck.end();
if (connectedDatabase.rows[0]?.name !== databaseName) throw Error('Isolated database connection guard failed.');
const apiPort = 4311;
const webPort = 5178;
const apiBase = `http://127.0.0.1:${apiPort}/api/v1`;
const webBase = `http://127.0.0.1:${webPort}`;
const qaEmail = `modal-${databaseName}@qa.test`;
const qaPassword = `${randomBytes(22).toString('hex')}Q!`;
const env = {
  ...process.env,
  DATABASE_URL: databaseUrl.toString(),
  DATABASE_URL_UNPOOLED: databaseUrl.toString(),
  ADMIN_EMAIL: qaEmail,
  ADMIN_PASSWORD: qaPassword,
  PORT: String(apiPort),
  FRONTEND_ORIGIN: webBase,
  VITE_API_BASE_URL: apiBase,
  PUBLIC_REGISTRATION_ENABLED: 'true',
  VITE_PUBLIC_REGISTRATION_ENABLED: 'true',
  EMAIL_OTP_HMAC_KEY: randomBytes(32).toString('hex'),
};
process.env.PORT = env.PORT;
process.env.FRONTEND_ORIGIN = env.FRONTEND_ORIGIN;
process.env.EMAIL_OTP_HMAC_KEY = env.EMAIL_OTP_HMAC_KEY;

process.env.VITE_API_BASE_URL = apiBase;
process.env.PUBLIC_REGISTRATION_ENABLED = env.PUBLIC_REGISTRATION_ENABLED;
process.env.VITE_PUBLIC_REGISTRATION_ENABLED = env.VITE_PUBLIC_REGISTRATION_ENABLED;
function run(command, args) {
  const result = spawnSync(command, args, { cwd: root, env, stdio: 'inherit' });
  if (result.status !== 0) throw Error(`${command} failed with exit ${result.status}`);
}
run(process.execPath, [prismaCli, 'migrate', 'deploy', '--config', join(root, 'backend', 'prisma7.config.ts')]);
const { prisma, pool } = await import('../backend/src/infrastructure/database/prisma.js');
const { passwordHash } = await import('../backend/src/business.js');
const prismaDb = await prisma.$queryRaw`SELECT current_database() AS name`;
if (prismaDb[0]?.name !== databaseName) throw Error('Prisma connected outside the isolated QA database.');
await prisma.user.create({ data: { email: qaEmail, name: 'Transaction Modal QA', passwordHash: passwordHash(qaPassword), role: 'ADMIN' } });
const { createApp } = await import('../backend/src/create-app.js');
const { businessRouter } = await import('../backend/src/business.js');
const apiServer = createApp(businessRouter()).listen(apiPort, '127.0.0.1');
const { createServer: createViteServer } = await import('vite');
const webServer = await createViteServer({ root: join(root, 'frontend'), configFile: join(root, 'frontend/vite.config.js'), server: { host: '127.0.0.1', port: webPort, strictPort: true } });
await webServer.listen();
let browser;
const sleep = (ms) => delay(ms);
async function waitForHealth() {
  for (let attempt = 0; attempt < 160; attempt++) {
    try { if ((await qaFetch(`${apiBase}/health`)).ok) return; } catch { continue; }
    await sleep(250);
  }
  throw Error(`Temporary API did not become healthy (listening=${apiServer.listening}, port=${apiPort}).`);
}
async function waitForWeb() {
  for (let attempt = 0; attempt < 160; attempt++) {
    try { if ((await qaFetch(webBase)).ok) return; } catch { continue; }
    await sleep(250);
  }
  throw Error(`Temporary Vite server did not become ready (listening=${webServer.httpServer?.listening}, port=${webPort}).`);
}
async function stop() {
  await browser?.close().catch(() => {});
  await webServer.close();
  await new Promise((resolve) => apiServer.close(() => resolve()));
  await prisma.$disconnect().catch(() => {});
  await pool.end();
}
try {
  await waitForHealth();
  await waitForWeb();
  const { token } = await qaLogin(apiBase, qaEmail, qaPassword);
  const call = async (path, body) => {
    const response = await qaFetch(`${apiBase}/${path}`, { method: body ? 'POST' : 'GET', headers: { authorization: `Bearer ${token}`, ...(body ? { 'content-type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
    const result = await response.json();
    assert.ok(response.ok, `${path}: ${result.error ?? response.status}`);
    return result;
  };
  const branch = await call('branches', { name: 'Modal QA Branch', code: `${databaseName.slice(-6)}B` });
  const network = await call('networks', { name: 'Modal QA Network', code: `${databaseName.slice(-6)}N`, lowStock: '0' });
  const sim = await call('sims', { number: `07${randomBytes(4).toString('hex').slice(0, 8)}`, networkId: network.id });
  const stock = await call('stocks', { code: `S-${databaseName.slice(-6)}`, simId: sim.id, branchId: branch.id });
  const supplier = await call('suppliers', { name: 'Modal QA Supplier', phone: '0700000100' });
  const customer = await call('customers', { name: 'Modal QA Customer', phone: '0700000101', creditLimit: '50000', branchId: branch.id });
  const internationalCustomer = await call('customers', { name: 'International Phone QA', phone: '+93 700 000 102', creditLimit: '0', branchId: branch.id });
  assert.equal(internationalCustomer.phone, '+93 700 000 102', 'international number is stored as text');
  const agency = await call('agencies', { name: 'Phone QA Agency', code: `A-${databaseName.slice(-6)}`, phone: '+93 700 000 103', branchId: branch.id });
  const employee = await call('employees', { name: 'Phone QA Employee', phone: '0700000104', salary: '0' });
  assert.equal(agency.phone, '+93 700 000 103', 'agency phone retains country code as text');
  assert.equal(employee.phone, '0700000104', 'employee phone retains leading zero as text');
  const adminCreatedUser = await call('users', { name: 'Phone QA User', email: `phone-${databaseName}@qa.test`, phone: '+93 700 000 105', password: `${randomBytes(22).toString('hex')}Q!`, role: 'SALES', active: 'true' });
  assert.equal(adminCreatedUser.phone, '+93 700 000 105', 'user phone retains country code as text');
  await assert.rejects(() => call('customers', { name: 'Invalid Phone QA', phone: '12abc', creditLimit: '0', branchId: branch.id }), /Invalid phone number/);
  await call('finance', { kind: 'CAPITAL', currency: 'AFN', amount: '100000', reference: `CAP-${databaseName}`, note: 'isolated modal QA funding', branchId: branch.id });

  const chromePath = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
  const edgePath = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
  browser = await chromium.launch({ headless: true, ...(existsSync(chromePath) ? { executablePath: chromePath } : existsSync(edgePath) ? { executablePath: edgePath } : {}) });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: webBase });
  const page = await context.newPage();
  const errors = [];
  let documentNavigations = 0;
  page.on('framenavigated', (frame) => { if (frame === page.mainFrame()) documentNavigations++; });
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('requestfailed', (request) => { if (request.failure()?.errorText !== 'net::ERR_ABORTED') errors.push(`${request.method()} ${request.url()}: ${request.failure()?.errorText}`); });
  const mutationCount = { purchases: 0, sales: 0 };
  page.on('request', (request) => { if (request.method() === 'POST' && /\/api\/v1\/(purchases|sales)$/.test(request.url())) mutationCount[request.url().endsWith('/purchases') ? 'purchases' : 'sales']++; });
  await page.goto(webBase);
  await page.waitForTimeout(250);
  const registerLink = page.locator('.login-card .registration-link');
  assert.ok(await registerLink.count(), 'registration entry is available in the isolated QA configuration');
  await registerLink.click();
  const registrationPhone = page.locator('.registration-form input[name="phone"]');
  assert.equal(await registrationPhone.getAttribute('type'), 'tel');
  assert.equal(await registrationPhone.getAttribute('inputmode'), 'tel');
  assert.equal(await registrationPhone.getAttribute('autocomplete'), 'tel');
  assert.equal(await registrationPhone.getAttribute('dir'), 'ltr');
  await registrationPhone.fill('0700000100');
  assert.equal(await registrationPhone.evaluate((el) => el.checkValidity()), true, 'registration accepts a valid local number with leading zero');
  await registrationPhone.fill('+93 700 000 101');
  assert.equal(await registrationPhone.evaluate((el) => el.checkValidity()), true, 'registration accepts a formatted international number');
  await registrationPhone.fill('123');
  assert.equal(await registrationPhone.evaluate((el) => el.checkValidity()), false, 'registration rejects too few digits');
  await page.locator('.registration-form .registration-link').click();
  await qaBrowserLogin(page, qaEmail, qaPassword);
  try { await page.locator('.shell').waitFor({ timeout: 10000 }); }
  catch { console.error('Login diagnostics:', await page.locator('.login-card').innerText().catch(() => 'login screen missing'), errors); throw Error('Browser login did not reach the authenticated app.'); }
  assert.equal(await page.locator('html').getAttribute('dir'), 'ltr', 'English layout is left-to-right');

  async function navigate(label) {
    await page.getByRole('button', { name: label, exact: true }).first().click();
    await page.getByRole('heading', { name: label, exact: true }).first().waitFor();
  }
  async function openModal(triggerName, modalTitle) {
    await page.getByRole('button', { name: triggerName, exact: true }).click();
    const dialog = page.getByRole('dialog', { name: modalTitle });
    await dialog.waitFor();
    assert.equal(await page.evaluate(() => document.body.style.overflow), 'hidden');
    await page.waitForFunction(() => document.querySelector('[role="dialog"]')?.contains(document.activeElement));
    assert.equal(await dialog.evaluate((el) => el.contains(document.activeElement)), true, 'focus moves into modal');
    const focusable = dialog.locator('button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])');
    const first = focusable.first(), last = focusable.last();
    await last.focus();
    await page.keyboard.press('Tab');
    assert.equal(await first.evaluate((el) => el === document.activeElement), true, 'Tab wraps from the last control to the first');
    await page.keyboard.press('Shift+Tab');
    assert.equal(await last.evaluate((el) => el === document.activeElement), true, 'Shift+Tab wraps from the first control to the last');
    await first.focus();
    return dialog;
  }
  async function closeViaEscape(dialog) {
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'detached' });
  }
  async function closeViaX(dialog) {
    await dialog.getByRole('button', { name: 'Cancel' }).first().click();
    await dialog.waitFor({ state: 'detached' });
  }

  await navigate('Purchases');
  let dialog = await openModal('New purchase', 'New purchase');
  const emptyPurchaseRequests = mutationCount.purchases;
  await dialog.locator('.form-actions button.primary').click();
  await page.waitForTimeout(150);
  assert.equal(mutationCount.purchases, emptyPurchaseRequests, 'native required validation prevents empty purchase request');
  await closeViaEscape(dialog);
  await page.waitForFunction(() => document.activeElement?.matches('.page-title .tools button.primary'));
  assert.equal(await page.getByRole('button', { name: 'New purchase', exact: true }).evaluate((el) => el === document.activeElement), true, 'focus restored to purchase opener');
  dialog = await openModal('New purchase', 'New purchase');
  await closeViaX(dialog);
  dialog = await openModal('New purchase', 'New purchase');
  await dialog.getByLabel('Cost', { exact: true }).fill('100');
  page.once('dialog', (nativeDialog) => nativeDialog.accept());
  await dialog.locator('.form-actions').getByRole('button', { name: 'Cancel', exact: true }).click();
  await dialog.waitFor({ state: 'detached' });

  dialog = await openModal('New purchase', 'New purchase');
  const purchaseReference = await dialog.getByLabel('Reference', { exact: true }).inputValue();
  await dialog.locator('.form-grid select').nth(1).selectOption(supplier.id);
  await dialog.locator('.form-grid select').nth(2).selectOption(stock.id);
  const purchaseAmounts = dialog.locator('.form-grid input[inputmode="decimal"]');
  const liveAmount = purchaseAmounts.nth(0);
  await liveAmount.click();
  for (const key of ['1', '2', '.', '5']) {
    await page.keyboard.press(key);
    assert.equal(await liveAmount.evaluate((el) => el === document.activeElement), true, `focus remains after ${key}`);
  }
  assert.equal(await liveAmount.inputValue(), '12.5', 'keyboard accepts decimal digits continuously');
  await liveAmount.evaluate((el) => el.setSelectionRange(2, 2));
  await page.keyboard.press('9');
  assert.equal(await liveAmount.inputValue(), '129.5', 'editing inserts at the selected cursor position');
  assert.equal(await liveAmount.evaluate((el) => el.selectionStart), 3, 'cursor remains immediately after inserted digit');
  await liveAmount.evaluate((el) => el.setSelectionRange(0, el.value.length));
  await page.keyboard.press('Control+C');
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), '129.5', 'keyboard copy preserves selected numeric text');
  await liveAmount.press('End');
  await page.keyboard.press('Control+V');
  assert.equal(await liveAmount.inputValue(), '129.5129.5', 'keyboard paste inserts copied numeric text');
  await page.keyboard.press('Control+A');
  await page.keyboard.press('Backspace');
  assert.equal(await liveAmount.inputValue(), '', 'keyboard deletion works');
  await page.keyboard.insertText('10');
  assert.equal(await liveAmount.evaluate((el) => el === document.activeElement), true, 'focus remains after paste-style insertion');
  await purchaseAmounts.nth(1).fill('100');
  await purchaseAmounts.nth(2).fill('101');
  assert.match(await dialog.locator('.transaction-summary').innerText(), /100/);
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await dialog.locator('.field-error').filter({ hasText: /cannot exceed/i }).waitFor();
  assert.equal(await purchaseAmounts.nth(1).inputValue(), '100', 'failed submit preserves entered values');
  await purchaseAmounts.nth(2).fill('40');
  const beforePurchaseRows = mutationCount.purchases;
  const purchaseSubmit = dialog.getByRole('button', { name: 'Save', exact: true });
  await purchaseSubmit.dblclick();
  await page.waitForTimeout(500);
  if (await dialog.count()) console.log('Purchase submit response:', await dialog.innerText());
  await dialog.waitFor({ state: 'detached' });
  assert.equal(mutationCount.purchases - beforePurchaseRows, 1, 'duplicate click creates one purchase request');
  await page.getByText(purchaseReference, { exact: true }).waitFor();
  assert.match(await page.locator('.workspace-stats .kpi').nth(0).innerText(), /1/, 'purchase summary cards refresh with record count');

  await navigate('Sales');
  dialog = await openModal('New sale', 'New sale');
  const beforeRequired = mutationCount.sales;
  await dialog.locator('.form-actions button.primary').click();
  await page.waitForTimeout(200);
  assert.equal(mutationCount.sales, beforeRequired, 'native required validation prevents empty request');
  const saleReference = await dialog.getByLabel('Reference', { exact: true }).inputValue();
  await dialog.locator('.form-grid select').nth(1).selectOption(customer.id);
  await dialog.locator('.form-grid select').nth(2).selectOption(stock.id);
  await dialog.getByLabel('Destination phone', { exact: true }).fill('0700000101');
  assert.equal(await dialog.getByLabel('Destination phone', { exact: true }).getAttribute('type'), 'tel');
  await dialog.getByLabel('Destination phone', { exact: true }).fill('+93 700 000 102');
  const saleAmounts = dialog.locator('.form-grid input[inputmode="decimal"]');
  await saleAmounts.nth(0).fill('2');
  await saleAmounts.nth(1).fill('60');
  await saleAmounts.nth(2).fill('20');
  assert.match(await dialog.locator('.transaction-summary').innerText(), /40/);
  const saleSubmit = dialog.locator('.form-actions button.primary');
  const beforeSaleRows = mutationCount.sales;
  const navigationCountBeforeSale = documentNavigations;
  await page.route(`${apiBase}/sales`, async (route) => { await delay(500); await route.continue(); });
  const salePostStarted = page.waitForRequest((request) => request.url() === `${apiBase}/sales` && request.method() === 'POST');
  await saleSubmit.dblclick();
  await salePostStarted;
  await page.keyboard.press('Escape');
  assert.equal(await dialog.isVisible(), true, 'Escape cannot close a submitting modal');
  await dialog.waitFor({ state: 'detached' });
  await page.unroute(`${apiBase}/sales`);
  assert.equal(mutationCount.sales - beforeSaleRows, 1, 'duplicate click creates one sale request');
  await page.getByText(saleReference, { exact: true }).waitFor();
  await page.getByText('Pending', { exact: true }).first().waitFor();
  assert.equal(documentNavigations, navigationCountBeforeSale, 'sale submission did not navigate or reload');
  assert.match(await page.locator('.workspace-stats .kpi').nth(2).innerText(), /1/, 'pending summary card refreshed');

  const { prisma: checkPrisma } = await import('../backend/src/infrastructure/database/prisma.js');
  const { balance } = await import('../backend/src/finance.js');
  const purchase = await checkPrisma.purchase.findUnique({ where: { reference: purchaseReference } });
  const sale = await checkPrisma.sale.findUnique({ where: { reference: saleReference } });
  const refreshedStock = await checkPrisma.stock.findUnique({ where: { id: stock.id } });
  assert.equal(purchase.status, undefined, 'purchase has no provider status');
  assert.equal(purchase.amount, 1000n);
  assert.equal(purchase.cost, 10000n);
  assert.equal(purchase.paid, 4000n);
  assert.equal(purchase.cost - purchase.paid, 6000n, 'supplier payable is the unpaid balance');
  assert.equal(sale.status, 'PENDING', 'pending provider request remains pending');
  assert.equal(refreshedStock.available, 800n);
  assert.equal(refreshedStock.reserved, 200n);
  assert.equal(await balance(checkPrisma, 'AP', 'AFN', supplier.id), -6000n, 'supplier payable balance reflects unpaid purchase amount');
  assert.equal(await balance(checkPrisma, 'AR', 'AFN', customer.id), 0n, 'pending sale does not post customer receivable before provider confirmation');
  assert.equal(await balance(checkPrisma, 'CASH'), 9996000n, 'cash balance reflects capital less purchase payment, with pending sale unposted');
  const purchaseJournal = await checkPrisma.journal.findFirst({ where: { reference: `PURCHASE:${purchaseReference}` }, include: { lines: true } });
  assert.ok(purchaseJournal, 'purchase posts accounting journal');
  assert.equal(purchaseJournal.lines.reduce((sum, line) => sum + line.debit, 0n), purchaseJournal.lines.reduce((sum, line) => sum + line.credit, 0n), 'purchase journal balances');
  assert.equal(purchaseJournal.lines.find((line) => line.account === 'INVENTORY')?.debit, 10000n, 'purchase inventory debit matches cost');
  assert.equal(purchaseJournal.lines.find((line) => line.account === 'CASH')?.credit, 4000n, 'purchase cash credit matches paid amount');
  assert.equal(purchaseJournal.lines.find((line) => line.account === 'AP' && line.partyId === supplier.id)?.credit, 6000n, 'supplier payable matches unpaid amount');
  const saleJournal = await checkPrisma.journal.findFirst({ where: { reference: `SALE:${saleReference}` } });
  assert.equal(saleJournal, null, 'pending sale does not post successful provider journal');
  await checkPrisma.$disconnect();

  await navigate('System Settings');
  const companyPhone = page.locator('.system-settings-form input[type="tel"]');
  await companyPhone.waitFor();
  const originalCompanyPhone = await companyPhone.inputValue();
  assert.equal(await companyPhone.getAttribute('inputmode'), 'tel', 'company settings use telephone input mode');
  assert.equal(await companyPhone.getAttribute('autocomplete'), 'tel', 'company settings use telephone autocomplete');
  assert.equal(await companyPhone.getAttribute('dir'), 'ltr', 'company phone remains LTR');
  await companyPhone.fill('123');
  assert.equal(await companyPhone.evaluate((el) => el.checkValidity()), false, 'company settings reject too few phone digits');
  await companyPhone.fill('+93 700 000 100');
  assert.equal(await companyPhone.evaluate((el) => el.checkValidity()), true, 'company settings accept a formatted international number');
  await companyPhone.fill(originalCompanyPhone);
  for (const pageName of ['Customers', 'Suppliers', 'Agencies', 'Employees', 'Users']) {
    await navigate(pageName);
    await page.locator('.page-title .tools button.primary').click();
    const phone = page.locator('.form-grid input[type="tel"]');
    await phone.waitFor();
    assert.equal(await phone.getAttribute('inputmode'), 'tel', `${pageName} phone uses telephone input mode`);
    assert.equal(await phone.getAttribute('autocomplete'), 'tel', `${pageName} phone uses telephone autocomplete`);
    assert.equal(await phone.getAttribute('dir'), 'ltr', `${pageName} phone remains LTR`);
    if (pageName === 'Customers') {
      await phone.click();
      await phone.pressSequentially('0700000106');
      assert.equal(await phone.inputValue(), '0700000106', 'customer phone keyboard entry preserves leading zero');
      assert.equal(await phone.evaluate((el) => el === document.activeElement), true, 'customer phone keeps focus while typing');
      await phone.fill('12abc');
      assert.equal(await phone.evaluate((el) => el.checkValidity()), false, 'invalid phone is rejected by frontend validation');
    }
    await page.locator('.form-actions button').first().click();
  }

  // RTL, language, theme, and viewport smoke checks against both modal surfaces.
  for (const [pageName, trigger, title] of [['Sales', 'New sale', 'New sale'], ['Purchases', 'New purchase', 'New purchase']]) {
    await navigate(pageName);
    for (const viewport of [{ width: 390, height: 844 }, { width: 768, height: 1024 }, { width: 1440, height: 1000 }]) {
      await page.setViewportSize(viewport);
      dialog = await openModal(trigger, title);
      assert.ok((await dialog.boundingBox()).width <= viewport.width, `${pageName} modal fits ${viewport.width}px viewport`);
      if (viewport.width === 390) {
        const scroll = await dialog.locator('.transaction-modal-content').evaluate((el) => { el.scrollTop = el.scrollHeight; return { top: el.scrollTop, max: el.scrollHeight - el.clientHeight }; });
        assert.ok(scroll.max > 0 && scroll.top > 0, `${pageName} modal content scrolls internally on mobile`);
        assert.equal(await page.evaluate(() => document.body.style.overflow), 'hidden', 'background remains scroll-locked');
      }
      await closeViaX(dialog);
    }
  }
  await navigate('Sales');
  for (const code of ['ps-AF', 'fa-AF']) {
    await page.locator('.language-trigger').click();
    await page.getByRole('menuitemradio').nth(code === 'ps-AF' ? 1 : 2).click();
    await page.waitForTimeout(120);
    const direction = await page.locator('html').getAttribute('dir');
    assert.equal(direction, 'rtl');
    await page.locator('.page-title .tools button.primary').click();
    await page.getByRole('dialog').waitFor();
    await page.keyboard.press('Escape');
  }
  for (const [mode, colorScheme, expectedDark] of [['light', 'light', false], ['dark', 'dark', true], ['system', 'dark', true]]) {
    await page.emulateMedia({ colorScheme });
    await page.evaluate((value) => localStorage.setItem('m2u.theme.mode', value), mode);
    await page.reload();
    if (await page.locator('.login-card').count()) {
      await qaBrowserLogin(page, qaEmail, qaPassword);
    }
    await page.locator('.shell').waitFor();
    assert.equal(await page.locator('html').evaluate((el) => el.classList.contains('dark')), expectedDark, `${mode} theme applies`);
  }
  assert.deepEqual(errors, [], 'browser has no uncaught errors');
  console.log(`PASS transaction modal browser and ledger QA; isolated database ${databaseName}; one purchase, one pending sale; no successful sale journal.`);
  console.log('PASS open/close (Cancel, Escape, X), dirty confirmation, native required checks, keyboard digit/decimal/delete/edit/paste input with focus checks, live calculations, leading-zero and +93 phone validation, invalid-phone rejection, summary calculation, failed value retention, duplicate click guard, table refresh, focus restoration, responsive widths, Pashto/Dari RTL, purchase journal and inventory reservation checks.');
} finally {
  await stop();
  if (/^m2u_modal_qa_[a-f0-9]{12}$/.test(databaseName) && databaseName !== 'm2u_topup') {
    const cleanup = new Client({ connectionString: adminUrl.toString() });
    await cleanup.connect();
    try {
      assert.equal((await cleanup.query('SELECT current_database() AS name')).rows[0].name, 'postgres', 'cleanup connection is restricted to postgres maintenance DB');
      const sessions = await cleanup.query('SELECT pid FROM pg_stat_activity WHERE datname=$1 AND pid <> pg_backend_pid()', [databaseName]);
      assert.equal(sessions.rowCount, 0, 'all isolated QA database connections are closed');
      const qaDb = await cleanup.query('SELECT 1 FROM pg_database WHERE datname=$1', [databaseName]);
      if (qaDb.rowCount) await cleanup.query(`DROP DATABASE "${databaseName}"`);
      assert.equal((await cleanup.query('SELECT 1 FROM pg_database WHERE datname=$1', [databaseName])).rowCount, 0, 'isolated QA database is removed');
    } finally {
      await cleanup.end();
    }
    console.log('PASS isolated transaction QA database safely dropped after verification.');
  }
}
