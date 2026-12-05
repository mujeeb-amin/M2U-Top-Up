import { chromium } from 'playwright';
import { mkdir } from 'node:fs/promises';
import assert from 'node:assert/strict';
import process from 'node:process';
import console from 'node:console';

const site = 'http://localhost:5173';
const isolatedApi = 'http://localhost:4010/api/v1';
const qaEmail = process.env.QA_EMAIL;
const qaPassword = process.env.QA_PASSWORD;
if (!qaEmail || !qaPassword)
  throw Error('Set QA_EMAIL and QA_PASSWORD for the isolated test database');
const screenshots = 'qa-screenshots';
await mkdir(screenshots, { recursive: true });

const browser = await chromium.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true,
  args: ['--no-first-run', '--disable-extensions'],
});
const context = await browser.newContext({
  viewport: { width: 1920, height: 1080 },
  acceptDownloads: true,
});
const page = await context.newPage();
const errors = [];
const failedRequests = [];
let dashboardRequests = 0;

page.on('pageerror', (error) => errors.push(error.message));
page.on('console', (message) => {
  if (message.type() === 'error') errors.push(message.text());
});
page.on('requestfailed', (request) =>
  failedRequests.push(
    `${request.method()} ${request.url()}: ${request.failure()?.errorText}`,
  ),
);
await page.route('http://localhost:4000/api/v1/**', async (route) => {
  const target = route
    .request()
    .url()
    .replace('http://localhost:4000/api/v1', isolatedApi);
  if (target.endsWith('/dashboard')) dashboardRequests++;
  try {
    await route.fulfill({ response: await route.fetch({ url: target }) });
  } catch (error) {
    failedRequests.push(`${target}: ${error.message}`);
    await route.abort();
  }
});

const pages = [
  ['dashboard', 'Dashboard'],
  ['networks', 'Networks'],
  ['sims', 'SIM cards'],
  ['packages', 'Packages'],
  ['purchases', 'Purchases'],
  ['sales', 'Sales'],
  ['suppliers', 'Suppliers'],
  ['customers', 'Customers'],
  ['agencies', 'Agencies'],
  ['branches', 'Branches'],
  ['stocks', 'Inventory'],
  ['transfers', 'Transfers'],
  ['movements', 'Movements'],
  ['finance', 'Cash & payments'],
  ['employees', 'Employees'],
  ['journals', 'Journal'],
  ['balances', 'Trial balance'],
  ['reports', 'Profit & loss'],
  ['users', 'Users'],
  ['audit', 'Audit log'],
];

async function loginIfNeeded() {
  await page.locator('.login form, .hero').first().waitFor();
  if (await page.locator('.login form').count()) {
    await page.locator('input[name="email"]').fill(qaEmail);
    await page.locator('input[name="password"]').fill(qaPassword);
    await page.getByRole('button', { name: /Sign in|ننوتل|ورود/ }).click();
    await page.locator('.hero').waitFor();
  }
}

try {
  await page.goto(site);
  await loginIfNeeded();
  const storage = await page.evaluate(async () => {
    return {
      local: Object.fromEntries(Object.entries(globalThis.localStorage)),
    };
  });
  assert.equal(storage.local['m2u-topup.language'], 'en');
  assert.equal(
    Object.values(storage.local).some((value) => value.includes(qaPassword)),
    false,
  );
  assert.equal(await page.locator('.dashboard-refresh').count(), 1);
  const beforeRefresh = dashboardRequests;
  await page.locator('.dashboard-refresh').click();
  await page.locator('.dashboard-refresh:not(:disabled)').waitFor();
  assert.equal(dashboardRequests, beforeRefresh + 1);

  for (const [key, label] of pages) {
    const item = page.locator(`aside nav button[title="${label}"]`);
    await item.click();
    await page.locator('.content').waitFor();
    if (key === 'dashboard') await page.locator('.hero').waitFor();
    else
      await page
        .locator('.page-title h1')
        .getByText(label, { exact: true })
        .waitFor();
    await page.screenshot({
      path: `${screenshots}/${key}.png`,
      fullPage: false,
    });
  }

  await page.locator('aside nav button[title="Networks"]').click();
  await page.locator('.table-search input').fill('unlikely-search-value');
  await page.getByText('No records').first().waitFor();
  await page.locator('.table-search input').fill('');
  const csv = page.waitForEvent('download');
  await page.getByRole('button', { name: 'CSV' }).click();
  assert.match((await csv).suggestedFilename(), /^networks-page-/);
  await page.getByRole('button', { name: 'New record' }).click();
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  assert.equal((await page.locator('form :invalid').count()) > 0, true);
  await page.getByRole('button', { name: 'Cancel' }).first().click();

  const language = page.locator('.language-trigger');
  for (const [name, direction] of [
    ['پښتو', 'rtl'],
    ['دری', 'rtl'],
    ['English', 'ltr'],
  ]) {
    await language.click();
    await page.getByRole('menuitemradio', { name }).click();
    assert.equal(await page.locator('html').getAttribute('dir'), direction);
    await page.reload();
    assert.equal(await page.locator('html').getAttribute('dir'), direction);
    await loginIfNeeded();
  }
  await page.getByRole('button', { name: 'Theme' }).click();
  assert.equal(
    await page.locator('html').evaluate((el) => el.classList.contains('dark')),
    true,
  );
  await page.reload();
  assert.equal(
    await page.locator('html').evaluate((el) => el.classList.contains('dark')),
    true,
  );
  await loginIfNeeded();
  await page.getByRole('button', { name: 'Theme' }).click();
  await page.locator('aside nav button[title="Dashboard"]').click();
  await page.locator('header button[aria-controls="app-sidebar"]').click();
  assert.equal(
    await page
      .locator('header button[aria-controls="app-sidebar"]')
      .getAttribute('aria-expanded'),
    'false',
  );
  await page.locator('header button[aria-controls="app-sidebar"]').click();

  for (const [name, width, height] of [
    ['laptop', 1366, 768],
    ['tablet', 768, 1024],
    ['mobile', 390, 844],
  ]) {
    await page.setViewportSize({ width, height });
    await page.screenshot({
      path: `${screenshots}/dashboard-${name}.png`,
      fullPage: false,
    });
    const overflow = await page.evaluate(
      () =>
        globalThis.document.documentElement.scrollWidth -
        globalThis.document.documentElement.clientWidth,
    );
    assert.ok(overflow <= 1, `${name} horizontal overflow: ${overflow}px`);
    if (name === 'mobile') {
      await page.locator('header button[aria-controls="app-sidebar"]').click();
      await page.locator('aside nav button[title="Networks"]').click();
      assert.equal(await page.locator('.mobile-sidebar-open').count(), 0);
    }
  }

  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.locator('aside nav button[title="Dashboard"]').click();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await page.getByRole('button', { name: 'Sign in' }).waitFor();
  assert.deepEqual(errors, []);
  assert.deepEqual(failedRequests, []);
  console.log(
    `Browser QA passed: ${pages.length} pages, dashboard refresh, CSV, form validation, 3 languages, theme and IndexedDB persistence, 4 viewports, login/logout. Screenshots: ${screenshots}`,
  );
} finally {
  await browser.close();
}
