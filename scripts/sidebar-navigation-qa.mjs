import { qaFetch } from './qa-loopback-http.mjs';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright';

const root = process.cwd();
const site = 'http://127.0.0.1:5178';
const vite = spawn(
  process.execPath,
  [join(root, 'node_modules/vite/bin/vite.js'), '--host', '127.0.0.1', '--port', '5178', '--strictPort'],
  { cwd: join(root, 'frontend'), stdio: ['ignore', 'pipe', 'pipe'] },
);
let viteOutput = '';
vite.stdout.on('data', (chunk) => (viteOutput += chunk.toString()));
vite.stderr.on('data', (chunk) => (viteOutput += chunk.toString()));

const chromePath = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const browser = await chromium.launch({
  headless: true,
  ...(existsSync(chromePath) ? { executablePath: chromePath } : {}),
});
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
const page = await context.newPage();
await context.tracing.start({ screenshots: true, snapshots: true, sources: true });
page.setDefaultTimeout(7000);
page.setDefaultNavigationTimeout(10000);
const errors = [];
const apiCalls = [];
const mockedRoles = [];
const settingsFixture = {
  systemName: 'M2U & Top-Up', companyName: 'Afghan Power', email: '', phone: '', address: '', website: '', logo: null,
  defaultLanguage: 'en', timeZone: 'Asia/Kabul', dateFormat: 'locale', hourCycle: '24', numberFormat: 'latin',
  displayCurrency: 'AFN', currencyDisplay: 'code', decimalFormat: 'fixed', thousandsSeparator: true,
  passwordMinLength: 12, sessionTimeoutMinutes: 480, loginAttemptLimit: 10, requireAdminEmailOtp: true, requireEmailOtp: false,
  publicRegistrationEnabled: true, registrationRequiresApproval: false,
  registration: { enabled: true, requireApproval: false, registrationBlockedByEnvironment: false, approvalRequiredByEnvironment: false },
  readOnly: false,
};
const notificationFixture = { inApp: true, lowStock: true, pendingApproval: true, failedTransaction: true, receivableReminder: true, payableReminder: true, paymentReminder: false };
page.on('pageerror', (error) => errors.push(error.stack ?? error.message));
page.on('console', async (message) => {
  if (message.type() === 'error') {
    const details = await Promise.all(message.args().map((argument) => argument.jsonValue().catch(() => '[unserializable]')));
    errors.push(`${message.text()} at ${JSON.stringify(message.location())} args=${JSON.stringify(details)}`);
  }
});

const approvals = [
  { id: 'p1', requesterId: 'other', approverRoles: ['ADMIN'], reference: 'AP-1', kind: 'FINANCE', payload: { kind: 'EXPENSE' }, amount: '100', currency: 'AFN', status: 'PENDING', events: [] },
  { id: 'p2', requesterId: 'other', approverRoles: ['MANAGER'], reference: 'AP-2', kind: 'FINANCE', payload: { kind: 'EXPENSE' }, amount: '100', currency: 'AFN', status: 'PENDING', events: [] },
  { id: 'p3', requesterId: 'qa-admin', approverRoles: ['ADMIN'], reference: 'AP-3', kind: 'FINANCE', payload: { kind: 'EXPENSE' }, amount: '100', currency: 'AFN', status: 'PENDING', events: [] },
];
let branchFixture = {
  id: 'qa-branch-confirmation',
  name: 'QA Confirmation Branch',
  code: 'QACB',
  province: '',
  district: '',
  active: true,
  createdAt: '2026-12-03T00:00:00.000Z',
};
const dashboard = {
  date: '2026-12-03T00:00:00.000Z',
  customers: 1,
  sales: '0',
  purchases: '0',
  available: '0',
  reserved: '0',
  pending: 0,
  failed: 0,
  agencies: 0,
  finance: { profit: '123400', afn: '2500000', usd: '15000', availableCredit: '900000', expenses: '12500', commissions: '4000', receivables: '80000', agencyReceivables: '10000', payables: '25000' },
  summary: { suppliers: 4, branches: 2, employees: 8, networks: 2, activeSims: 12, packages: 6, pendingApprovals: 1, successfulTransactions: 3, failedTransactions: 1, pendingTransactions: 1 },
  pendingApprovals: [{ id: 'approval-1', reference: 'AP-1', kind: 'FINANCE', amount: '10000', currency: 'AFN' }],
  recentActivities: [{ id: 'activity-1', actorId: 'qa-admin', actorName: 'QA User', action: 'SALE_CREATED', createdAt: '2026-12-03T10:00:00.000Z' }],
  topAgencies: [{ id: 'agency-1', name: 'QA Agency', sales: '45000' }],
  salesByService: [{ kind: 'TOPUP', amount: '40000', count: 2 }, { kind: 'PACKAGE', amount: '20000', count: 1 }],
  series: Array.from({ length: 7 }, (_, index) => ({ date: `2026-12-${String(index + 1).padStart(2, '0')}`, sales: String(index * 10000), purchases: String(index * 4000), profit: String(index * 3000), income: String(index * 4500), expenses: String(index * 1200) })),
  networks: [{ id: 'network-1', name: 'QA AWCC', code: 'AWCC', active: true, lowStock: '2500', available: '1000', reserved: '250', sales: '40000' }, { id: 'network-2', name: 'QA Roshan', code: 'ROSHAN', active: true, lowStock: '500', available: '800', reserved: '100', sales: '20000' }],
  recent: [{ id: 'sale-1', kind: 'TOPUP', price: '20000', status: 'SUCCESS', createdAt: '2026-12-04T08:00:00.000Z', network: 'QA AWCC' }],
  simBalances: [{ id: 'sim-1', number: '0700000000', available: '1000', reserved: '250' }],
};

await page.route(`${site}/api/v1/**`, async (route) => {
  const request = route.request();
  const url = new URL(request.url());
  const path = url.pathname.replace('/api/v1/', '');
  apiCalls.push(`${request.method()} ${path}${url.search}`);
  const headers = {
    'access-control-allow-origin': '*',
    'access-control-allow-headers': 'Content-Type, Authorization',
    'access-control-allow-methods': 'GET, POST, PUT, DELETE, OPTIONS',
  };
  if (request.method() === 'OPTIONS') {
    await route.fulfill({ status: 204, headers });
    return;
  }
  let body = {};
  if (path === 'branding') {
    body = { systemName: settingsFixture.systemName, companyName: settingsFixture.companyName, logo: settingsFixture.logo };
  } else if (path === 'display-preferences') {
    body = Object.fromEntries(['defaultLanguage', 'timeZone', 'dateFormat', 'hourCycle', 'numberFormat', 'displayCurrency', 'currencyDisplay', 'decimalFormat', 'thousandsSeparator'].map((key) => [key, settingsFixture[key]]));
  } else if (path === 'system-settings') {
    if (request.method() === 'PATCH') {
      const changes = request.postDataJSON();
      delete changes.password;
      Object.assign(settingsFixture, changes);
      settingsFixture.registration.requireApproval = settingsFixture.registrationRequiresApproval ?? false;
    }
    body = settingsFixture;
  } else if (path === 'system-information') {
    body = { version: '1.0.0', environment: 'test', backend: 'healthy', database: 'connected', lastSettingsUpdate: '2026-12-08T00:00:00.000Z', capabilities: { databaseBackups: true, isolatedRestore: true, automaticScheduling: false, rtlLanguages: true } };
  } else if (path === 'notification-preferences') {
    if (request.method() === 'PUT') Object.assign(notificationFixture, request.postDataJSON());
    body = notificationFixture;
  } else if (path === 'notifications') {
    body = { rows: [], total: 0 };
  } else if (path === 'login') {
    const email = request.postDataJSON().email ?? '';
    const role = email.startsWith('sales') ? 'SALES' : 'ADMIN';
    mockedRoles.push(role);
    body = {
      token: 'a'.repeat(64),
      user: { id: role === 'ADMIN' ? 'qa-admin' : 'qa-sales', name: 'QA User', email, role, emailVerified: true },
    };
  } else if (path === 'dashboard') {
    body = dashboard;
  } else if (path === 'services') {
    body = { postgres: true };
  } else if (path === 'approvals') {
    const requested = Number(url.searchParams.get('page') ?? '1');
    const pageSize = Number(url.searchParams.get('pageSize') ?? '25');
    body = {
      rows: requested === 1 ? approvals.slice(0, pageSize) : [],
      total: approvals.length,
      page: requested,
      pageSize,
    };
  } else if (path.startsWith('approval-policy')) {
    body = { enabled: false, threshold: null, approverRoles: ['ADMIN'], updatedAt: null };
  } else if (path === 'commission-policy') {
    body = { enabled: false, basis: 'FIXED', rounding: 'DOWN' };
  } else if (path === 'commission-contracts') {
    body = { rows: [], total: 0, page: 1, pageSize: 25 };
  } else if (path === 'fx' || path === 'periods') {
    body = { rows: [], total: 0, page: 1, pageSize: 25 };
  } else if (path === 'statements') {
    body = { customers: [], receivable: '0', customerAdvances: '0', salesRevenue: '0' };
  } else if (path === 'branches') {
    body = {
      rows: branchFixture.active ? [branchFixture] : [],
      total: branchFixture.active ? 1 : 0,
      page: 1,
      pageSize: 25,
    };
  } else if (path.startsWith('branches/')) {
    if (request.method() === 'PUT')
      branchFixture = { ...branchFixture, ...request.postDataJSON() };
    else if (request.method() === 'DELETE') branchFixture.active = false;
    body = request.method() === 'DELETE'
      ? { id: branchFixture.id, archived: true }
      : branchFixture;
  } else if (path === 'logout') {
    body = {};
  } else {
    body = { rows: [], total: 0, page: 1, pageSize: 25, labels: {}, summary: {} };
  }
  await route.fulfill({ status: 200, headers, contentType: 'application/json', body: JSON.stringify(body) });
});

async function signIn(email = 'admin@qa.local') {
  const emailBox = page.locator('input[name="email"]');
  await emailBox.waitFor({ state: 'visible' });
  await emailBox.fill(email);
  await page.locator('input[name="password"]').fill('navigation-qa-password');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.locator('.hero').waitFor();
}

async function openGroup(groupLabel) {
  const group = page.locator(`aside .nav-group-title[aria-label="${groupLabel}"]`);
  if ((await group.getAttribute('aria-expanded')) === 'false') await group.click();
}

try {
  let ready = false;
  for (let attempt = 0; attempt < 100; attempt++) {
    if (viteOutput.includes('ready in')) { ready = true; break; }
    try {
      const response = await qaFetch(site);
      if (response.ok) { ready = true; break; }
    } catch {
      // Vite may not be listening yet; the output and process state are checked below.
    }
    if (vite.exitCode !== null) throw new Error(`Vite exited early: ${viteOutput}`);
    await delay(100);
  }
  assert.equal(ready, true, `Vite did not become ready: ${viteOutput}`);
  await page.addInitScript(() => {
    if (!localStorage.getItem('m2u.qa.init')) {
      localStorage.setItem('m2u.topup.language', 'en');
      localStorage.setItem('m2u.theme', 'dark');
      localStorage.removeItem('m2u.sidebar.groups');
      localStorage.removeItem('m2u.sidebar.compact');
      localStorage.setItem('m2u.qa.init', 'true');
    }
  });
  await page.goto(site);
  console.log('Navigation QA: server ready, signing in');
  await signIn();
  await mkdir('qa-artifacts/ui-polish', { recursive: true });
  assert.equal(await page.locator('.dashboard-kpi').count(), 5, 'five primary dashboard KPIs render');
  assert.equal(await page.locator('.dashboard-redesign').evaluate((root) => {
    const children = [...root.children];
    return children.indexOf(root.querySelector('.dashboard-kpi-grid')) < children.indexOf(root.querySelector('.dashboard-summary-flat-grid'))
      && children.indexOf(root.querySelector('.dashboard-summary-flat-grid')) < children.indexOf(root.querySelector('.dashboard-overview-grid'));
  }), true, 'summary cards appear directly after the primary KPI cards and before charts');
  assert.equal(await page.locator('.dashboard-mini-stats>div').count(), 3, 'quick actions show pending, failed, and agency counts');
  assert.equal(await page.locator('.dashboard-summary-flat-grid>.summary-card').count(), 15, 'duplicate customer summary card is omitted; remaining cards stay unboxed and aligned');
  for (const title of ['Sales & purchases · 7 days', 'Sales by service type', 'Income and expenses', 'Top agencies', 'Recent system activities', 'Low stock alerts', 'Pending approvals', 'System health']) {
    await page.getByText(title, { exact: true }).first().waitFor();
  }
  await page.screenshot({ path: 'qa-artifacts/ui-polish/dashboard-desktop.png', fullPage: true });
  await page.setViewportSize({ width: 1024, height: 900 });
  await page.screenshot({ path: 'qa-artifacts/ui-polish/dashboard-tablet.png', fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: 'qa-artifacts/ui-polish/dashboard-mobile.png', fullPage: true });
  await page.setViewportSize({ width: 1440, height: 1000 });

  await page.locator('aside nav button[title="System Settings"]').click();
  const settingsCategories = page.getByRole('navigation', { name: 'Settings categories' });
  assert.equal(await settingsCategories.getByRole('button').count(), 10, 'all ten settings categories are present');
  const generalName = page.getByLabel('Company name');
  await generalName.fill('Uncommitted QA Name');
  await page.getByRole('button', { name: 'Reset', exact: true }).click();
  await generalName.waitFor();
  assert.equal(await generalName.inputValue(), 'Afghan Power', 'Reset discards the form draft');
  await generalName.fill('Browser QA Company');
  page.once('dialog', async (dialog) => { assert.match(dialog.message(), /unsaved changes/i); await dialog.dismiss(); });
  await settingsCategories.getByRole('button', { name: 'Localization' }).click();
  assert.equal(await page.locator('#system-settings-heading').innerText(), 'General Settings', 'cancel keeps the current section and draft');
  page.once('dialog', (dialog) => dialog.accept());
  await settingsCategories.getByRole('button', { name: 'Localization' }).click();
  assert.equal(await page.locator('#system-settings-heading').innerText(), 'Localization');
  assert.equal(await page.getByLabel('Company name').count(), 0, 'accepted warning leaves the section');
  await settingsCategories.getByRole('button', { name: 'General Settings' }).click();
  await page.getByLabel('Company name').fill('Browser QA Company');
  await page.locator('input[type="file"]').setInputFiles({
    name: 'qa-logo.png',
    mimeType: 'image/png',
    buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jgU8AAAAASUVORK5CYII=', 'base64'),
  });
  await page.locator('.system-settings-preview img').waitFor();
  await page.getByRole('button', { name: 'Save Changes' }).click();
  await page.locator('.system-settings-form [role="status"]').filter({ hasText: 'Saved' }).waitFor();
  await page.reload();
  await signIn();
  await page.locator('aside nav button[title="System Settings"]').click();
  assert.equal(await page.getByLabel('Company name').inputValue(), 'Browser QA Company', 'saved settings persist across page reload');
  await page.locator('.system-settings-preview img').waitFor();
  await page.getByRole('button', { name: 'Remove logo' }).click();
  await page.getByRole('button', { name: 'Save Changes' }).click();
  await page.locator('.system-settings-form [role="status"]').filter({ hasText: 'Saved' }).waitFor();

  await settingsCategories.getByRole('button', { name: 'Localization' }).click();
  await page.getByLabel('Default language').selectOption('fa-AF');
  await page.getByRole('button', { name: 'Reset', exact: true }).click();
  assert.equal(await page.getByLabel('Default language').inputValue(), 'en', 'Reset restores the saved locale preference');
  await settingsCategories.getByRole('button', { name: 'Currency Settings' }).click();
  await page.getByLabel('Preferred display currency').selectOption('USD');
  await page.getByRole('button', { name: 'Save Changes' }).click();
  await page.locator('.system-settings-form [role="status"]').filter({ hasText: 'Saved' }).waitFor();
  await settingsCategories.getByRole('button', { name: 'Security Settings' }).click();
  await page.getByLabel('Minimum password length').fill('16');
  await page.getByLabel('Current password').fill('navigation-qa-password');
  await page.getByRole('button', { name: 'Save Changes' }).click();
  await page.locator('.system-settings-form [role="status"]').filter({ hasText: 'Saved' }).waitFor();
  await settingsCategories.getByRole('button', { name: 'Registration Settings' }).click();
  await page.getByLabel('Public registration').selectOption('false');
  await page.getByLabel('Current password').fill('navigation-qa-password');
  await page.getByRole('button', { name: 'Save Changes' }).click();
  await page.locator('.system-settings-form [role="status"]').filter({ hasText: 'Saved' }).waitFor();
  await settingsCategories.getByRole('button', { name: 'Notification Settings' }).click();
  await page.getByRole('heading', { name: 'Notification preferences' }).waitFor();
  await page.getByLabel('Low stock alerts').uncheck();
  await page.getByRole('button', { name: 'Save Changes' }).click();
  await page.locator('.notification-center-embedded [role="status"]').filter({ hasText: 'Saved' }).waitFor();
  await settingsCategories.getByRole('button', { name: 'Appearance' }).click();
  await page.locator('.system-settings-content select').first().selectOption('dark');
  assert.equal(await page.locator('html').evaluate((node) => node.classList.contains('dark')), true);
  await settingsCategories.getByRole('button', { name: 'System Information' }).click();
  await page.getByText('1.0.0', { exact: true }).waitFor();
  await settingsCategories.getByRole('button', { name: 'Approval Settings' }).click();
  await page.getByRole('button', { name: 'Approval Settings', exact: true }).last().click();
  await page.locator('h1').getByText('Approval Settings').waitFor();
  await page.locator('aside nav button[title="System Settings"]').click();
  await page.getByRole('button', { name: 'Backup Settings' }).click();
  await page.locator('#system-settings-content').getByRole('button', { name: 'Database backups' }).click();
  await page.locator('h1').getByText('Database backups').waitFor();
  console.log('Settings browser QA passed: ten categories, Save/Reset, unsaved warning, reload persistence, notification and appearance controls, destinations and system information.');

  await page.locator('aside nav button[title="Branches"]').click();
  const branchSearch = page.locator('.table-search input');
  await branchSearch.fill(branchFixture.name);
  let branchRow = page.locator('tbody tr').filter({ hasText: branchFixture.name }).first();
  await branchRow.waitFor();
  await branchRow.locator('.action-edit').click();
  await page.locator('.dialog form input').first().fill('QA Confirmation Branch Edited');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await page.locator('.dialog').waitFor({ state: 'detached' });
  await branchSearch.fill('QA Confirmation Branch Edited');
  branchRow = page.locator('tbody tr').filter({ hasText: 'QA Confirmation Branch Edited' }).first();
  await branchRow.waitFor();
  await branchRow.locator('.action-delete').click();
  await page.locator('dialog.confirmation-dialog').getByRole('button', { name: 'Delete', exact: true }).click();
  await page.locator('dialog.confirmation-dialog').waitFor({ state: 'hidden' });
  assert.equal(branchFixture.active, false, 'edit then delete reaches the API');
  console.log('Navigation QA: edit/delete confirmation sequence passed');
  await page.locator('aside nav button[title="Dashboard"]').click();
  assert.equal(await page.locator('[role="status"].context-note').count(), 0, 'navigation clears the previous mutation notice');
  assert.equal(await page.locator('header button[title="Change password"]').count(), 1, 'header provides the password action');
  await page.locator('header button[aria-label="My profile"]').click();
  await page.locator('.personal-profile').waitFor();
  await page.getByRole('button', { name: 'Change email address' }).click();
  await page.getByRole('dialog', { name: 'Change email address' }).waitFor();
  await page.locator('button[aria-label="Cancel"]').click();
  await page.locator('aside nav button[title="Dashboard"]').click();

  assert.equal(await page.locator('aside nav button.active[title="Dashboard"]').count(), 1);
  await page.locator('aside .nav-group-title[aria-label="OPERATIONS"]').click();
  assert.equal(await page.locator('aside .nav-group-title[aria-label="OPERATIONS"]').getAttribute('aria-expanded'), 'false');
  assert.equal(JSON.parse(await page.evaluate(() => localStorage.getItem('m2u.sidebar.groups'))).operationsGroup, true);
  await openGroup('OPERATIONS');
  await page.locator('aside nav button[title="Approvals"]').waitFor();
  await page.locator('aside nav button[title="Approvals"] .nav-badge').getByText('1').waitFor();
  await page.locator('aside nav button[title="Approvals"]').click();
  await page.locator('.approval-workspace').waitFor();
  assert.equal(await page.locator('aside nav button.active[title="Approvals"]').count(), 1);
  await page.locator('.approval-tools input').fill('AP-');
  await page.locator('.approval-tools button[type="submit"]').click();
  assert.ok(apiCalls.some((call) => call.includes('approvals?page=1&pageSize=25&status=PENDING&q=AP-')), 'approval reference search is sent to the API');
  await page.screenshot({ path: 'qa-artifacts/ui-polish/approvals-desktop.png', fullPage: true });
  await page.locator('aside nav button[title="Dashboard"]').click();

  const pageSearch = page.locator('.nav-search input');
  await pageSearch.fill('Receivables');
  await page.locator('.nav-results').getByRole('button', { name: 'Receivables' }).click();
  await page.locator('.page-title h1').getByText('Scoped statements', { exact: true }).waitFor();

  const routeCases = [
    ['OPERATIONS', 'Sales', 'Sales'], ['OPERATIONS', 'Purchases', 'Purchases'],
    ['INVENTORY', 'Inventory', 'Inventory'], ['INVENTORY', 'Transfers', 'Transfers'],
    ['INVENTORY', 'Movements', 'Movements'], ['NETWORKS & PRODUCTS', 'Networks', 'Networks'],
    ['NETWORKS & PRODUCTS', 'SIM cards', 'SIM cards'], ['NETWORKS & PRODUCTS', 'Packages', 'Packages'],
    ['CONTACTS', 'Customers', 'Customers'], ['CONTACTS', 'Suppliers', 'Suppliers'],
    ['BRANCHES & AGENCIES', 'Branches', 'Branches'], ['BRANCHES & AGENCIES', 'Agencies', 'Agencies'],
    ['ACCOUNTING & FINANCE', 'Cash & Balances', 'Cash & Balances'],
    ['ACCOUNTING & FINANCE', 'Receivables', 'Scoped statements'],
    ['ACCOUNTING & FINANCE', 'Expenses', 'Cash & Balances'],
    ['ACCOUNTING & FINANCE', 'Journal Entries', 'Journal Entries'],
    ['ACCOUNTING & FINANCE', 'Trial balance', 'Trial balance'],
    ['HUMAN RESOURCES', 'Employees', 'Employees'],
    ['HUMAN RESOURCES', 'Salaries', 'Cash & Balances'],
    ['REPORTS', 'Reports', 'Profit & loss'],
    ['INVENTORY', 'Reconciliation', 'Inventory reconciliation'],
    ['ADMINISTRATION', 'Users', 'Users'], ['ADMINISTRATION', 'Audit Logs', 'Audit Logs'],
  ];
  for (const [group, label, heading] of routeCases) {
    await openGroup(group);
    const item = page.locator(`aside nav button[title="${label}"]`);
    await item.click();
    await page.locator('.content').waitFor();
    await page.locator('.page-title h1').getByText(heading, { exact: true }).waitFor();
    assert.equal(await item.evaluate((node) => node.classList.contains('active')), true, `${label} active state`);
  }
  console.log('Navigation QA: route map passed');

  for (const [group, label] of [['ACCOUNTING & FINANCE', 'Commissions']]) {
    await openGroup(group);
    await page.locator(`aside nav button[title="${label}"]`).click();
    await page.locator('.commission-workspace').waitFor();
    const tabs = page.locator('.commission-tabs [role="tab"]');
    assert.equal(await tabs.count(), 3, 'commission Transactions, Contracts and Settings tabs');
    await page.getByRole('tab', { name: 'Contracts', exact: true }).click();
    await page.locator('.commission-workspace form').first().waitFor();
    await page.screenshot({ path: 'qa-artifacts/ui-polish/commissions-contracts.png', fullPage: true });
    await page.getByRole('tab', { name: 'Settings', exact: true }).click();
    await page.locator('.commission-workspace select[name="basis"]').waitFor();
    await page.screenshot({ path: 'qa-artifacts/ui-polish/commissions-settings.png', fullPage: true });
    await page.getByRole('tab', { name: 'Transactions', exact: true }).click();
    await page.locator('.content .table-search input').waitFor();
    await page.locator('.content .table-search input').fill('COM-');
    assert.ok(apiCalls.some((call) => call.startsWith('GET commission-accruals')));
  }
  for (const [group, label, dialogTitle] of [
    ['ACCOUNTING & FINANCE', 'Currency exchange', 'Currency exchange'],
    ['ACCOUNTING & FINANCE', 'Accounting periods', 'Accounting periods'],
  ]) {
    await openGroup(group);
    await page.locator(`aside nav button[title="${label}"]`).click();
    await page.getByRole('dialog').waitFor();
    await page.getByRole('dialog').getByText(dialogTitle, { exact: false }).first().waitFor();
    await page.locator('.overlay').last().click({ position: { x: 2, y: 2 } });
  }
  await openGroup('ADMINISTRATION');
  await page.locator('aside nav button[title="Approval Settings"]').click();
  const policyReason = page.locator('.content section.panel input[name="reason"]');
  await policyReason.waitFor();
  assert.equal(await policyReason.getAttribute('autocomplete'), 'new-password', 'reason avoids unrelated saved credential autofill');
  await page.screenshot({ path: 'qa-artifacts/ui-polish/approval-settings.png', fullPage: true });

  const language = page.locator('.language-trigger');
  await language.click();
  const languageNames = await page.getByRole('menuitemradio').allTextContents();
  assert.deepEqual(languageNames.map((name) => name.trim()), ['English', 'پښتو', 'دری']);
  for (const [index, [name, direction]] of [['پښتو', 'rtl'], ['دری', 'rtl'], ['English', 'ltr']].entries()) {
    if (index > 0) await language.click();
    await page.getByRole('menuitemradio', { name }).click();
    assert.equal(await page.locator('html').getAttribute('dir'), direction);
    assert.equal(
      await page.locator('.nav-search input').getAttribute('placeholder'),
      ['پاڼه ولټوئ…', 'جستجوی صفحه…', 'Find a page…'][index],
      'page-search placeholder is readable in the selected language',
    );
    if (index === 0) {
      const sidebarBounds = await page.locator('aside').boundingBox();
      const mainBounds = await page.locator('main').boundingBox();
      assert.ok(sidebarBounds.x > mainBounds.x, 'RTL moves the sidebar to the right');
      await page.screenshot({ path: 'qa-artifacts/ui-polish/approval-settings-pashto.png', fullPage: true });
    }
  }

  await page.getByRole('button', { name: 'Theme' }).click();
  assert.equal(await page.locator('html').evaluate((node) => node.classList.contains('dark')), false);
  await page.getByRole('button', { name: 'Theme' }).click();
  assert.equal(await page.locator('html').evaluate((node) => node.classList.contains('dark')), true);
  console.log('Navigation QA: language, theme, and saved preferences passed');

  await page.locator('header button[aria-controls="app-sidebar"]').click();
  assert.equal(await page.locator('.shell.collapsed').count(), 1);
  const collapsedItems = page.locator('aside nav button:not(.nav-group-title)');
  assert.ok(await collapsedItems.count() > 25);
  const collapsedNav = page.locator('aside nav');
  assert.equal(await collapsedNav.evaluate((nav) => getComputedStyle(nav).scrollbarWidth), 'none', 'collapsed navigation hides the scrollbar track');
  assert.ok(await collapsedNav.evaluate((nav) => nav.scrollHeight > nav.clientHeight), 'collapsed navigation remains scrollable');
  await collapsedNav.evaluate((nav) => { nav.scrollTop = 80; });
  assert.ok(await collapsedNav.evaluate((nav) => nav.scrollTop > 0), 'collapsed navigation can scroll without a visible scrollbar');
  await collapsedNav.evaluate((nav) => { nav.scrollTop = 0; });
  for (const item of await collapsedItems.all()) {
    assert.ok(await item.getAttribute('title'), 'collapsed navigation item retains translated tooltip');
    const icon = item.locator('svg');
    assert.equal(await icon.count(), 1, `${await item.getAttribute('title')} has an icon`);
    assert.ok(await icon.isVisible(), `${await item.getAttribute('title')} icon remains visible`);
    const bounds = await item.boundingBox();
    assert.ok(bounds && Math.abs(bounds.width - 44) < 1 && Math.abs(bounds.height - 44) < 1, 'collapsed icon hit area is 44x44');
  }
  assert.ok(await page.locator('aside nav button[title="Stock Adjustments"] svg').isVisible(), 'authorized Stock Adjustments icon is visible while collapsed');
  await page.screenshot({ path: 'qa-artifacts/ui-polish/sidebar-collapsed.png', fullPage: true });
  await page.reload();
  await signIn();
  assert.equal(await page.locator('.shell.collapsed').count(), 1, 'compact sidebar preference persists');
  await page.locator('aside nav button[title="Approvals"] .nav-badge').getByText('1').waitFor();

  for (const [name, width, height] of [['desktop', 1366, 900], ['tablet', 768, 1024], ['mobile', 390, 844]]) {
    await page.setViewportSize({ width, height });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.ok(overflow <= 1, `${name} horizontal overflow: ${overflow}px`);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('header button[aria-controls="app-sidebar"]').click();
  assert.equal(await page.locator('.mobile-sidebar-open').count(), 1);
  await page.screenshot({ path: 'qa-artifacts/ui-polish/sidebar-mobile.png', fullPage: true });
  await page.locator('aside nav button[title="Networks"]').click();
  assert.equal(await page.locator('.mobile-sidebar-open').count(), 0, 'mobile drawer closes after navigation');

  await page.setViewportSize({ width: 1366, height: 900 });
  await page.getByRole('button', { name: /Sign out/ }).click();
  await signIn('sales@qa.local');
  assert.equal(await page.locator('aside nav button[title="Sales"]').count(), 1);
  assert.equal(await page.locator('aside nav button[title="Approvals"]').count(), 0);
  assert.equal(await page.locator('aside .nav-group-title[aria-label="ACCOUNTING & FINANCE"]').count(), 0);
  assert.deepEqual(errors, [], `Browser errors: ${errors.join('; ')}`);
  console.log(`Sidebar browser QA passed: ${routeCases.length} routes, 3 action panels, authorized approval count, role visibility, group/compact persistence, 3 languages, theme, desktop/tablet/mobile and drawer close.`);
} catch (error) {
  await mkdir('qa-artifacts', { recursive: true });
  await page.screenshot({ path: 'qa-artifacts/sidebar-failure.png', fullPage: true });
  await context.tracing.stop({ path: 'qa-artifacts/sidebar-trace.zip' });
  await writeFile('qa-artifacts/sidebar-log.txt', JSON.stringify({ error: String(error.stack), browserErrors: errors, apiCalls, dom: await page.locator('body').innerText() }, null, 2));
  console.error(
    'Sidebar navigation QA failed:', error,
    '\nVisible alert:', await page.locator('[role="alert"]').allTextContents().catch(() => []),
    '\nAPI calls:', apiCalls.slice(-18),
    '\nMocked roles:', mockedRoles,
    '\nSidebar titles:', await page.locator('aside nav button').evaluateAll((buttons) => buttons.map((button) => button.title)),
    '\nBrowser errors:', errors,
    '\nVite output:', viteOutput,
  );
  process.exitCode = 1;
} finally {
  await browser.close();
  vite.kill();
}
