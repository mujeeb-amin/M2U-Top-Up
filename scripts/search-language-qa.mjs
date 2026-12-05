import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright';
import process from 'node:process';
import console from 'node:console';

const root = process.cwd();
const site = process.env.SEARCH_QA_URL ?? 'http://127.0.0.1:5179';
const vite = process.env.SEARCH_QA_URL
  ? null
  : spawn(
      process.execPath,
      [join(root, 'node_modules/vite/bin/vite.js'), '--host', '127.0.0.1', '--port', '5179', '--strictPort'],
      { cwd: join(root, 'frontend'), stdio: ['ignore', 'pipe', 'pipe'] },
    );
let viteOutput = '';
vite?.stdout.on('data', (chunk) => (viteOutput += chunk.toString()));
vite?.stderr.on('data', (chunk) => (viteOutput += chunk.toString()));
const chromePath = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const browser = await chromium.launch({
  headless: true,
  ...(existsSync(chromePath) ? { executablePath: chromePath } : {}),
});
const page = await browser.newPage({ viewport: { width: 1365, height: 900 } });
const errors = [];
page.on('pageerror', (error) => errors.push(error.message));
page.on('console', (message) => {
  if (message.type() === 'error') errors.push(message.text());
});
await page.route('http://localhost:4000/api/v1/**', async (route) => {
  const path = new globalThis.URL(route.request().url()).pathname.replace('/api/v1/', '');
  let body = { rows: [], total: 0, page: 1, pageSize: 25, summary: {} };
  if (path === 'login') {
    body = {
      token: 'a'.repeat(64),
      user: { id: 'search-qa-admin', name: 'Search QA', role: 'ADMIN', totpEnabled: false },
    };
  } else if (path === 'services') body = { postgres: true };
  else if (path === 'dashboard') {
    body = {
      date: '2026-12-05T00:00:00.000Z', customers: 0, sales: '0', purchases: '0',
      available: '0', reserved: '0', pending: 0, failed: 0, agencies: 0,
      finance: { profit: '0', afn: '0', usd: '0' }, summary: { pendingApprovals: 0 },
      pendingApprovals: [], recentActivities: [], topAgencies: [], salesByService: [],
      series: [], networks: [], recent: [], simBalances: [],
    };
  } else if (path === 'approvals') body = { rows: [], total: 0, page: 1, pageSize: 100 };
  await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
});

try {
  let ready = false;
  for (let attempt = 0; attempt < 100; attempt++) {
    try {
      if ((await globalThis.fetch(site)).ok) { ready = true; break; }
    } catch { /* Vite is still starting. */ }
    if (vite && vite.exitCode !== null) throw new Error(`Vite exited: ${viteOutput}`);
    await delay(100);
  }
  assert.equal(ready, true, `Vite did not start: ${viteOutput}`);
  await page.goto(site);
  await page.locator('input[name="email"]').fill('search@qa.local');
  await page.locator('input[name="password"]').fill('search-qa-password');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.locator('.hero').waitFor();

  const dashboardIconSizes = await page.evaluate(() => ({
    kpi: globalThis.getComputedStyle(globalThis.document.querySelector('.dashboard-kpi .kpi-icon')).width,
    summary: globalThis.getComputedStyle(globalThis.document.querySelector('.dashboard-summary-flat-grid .summary-icon')).width,
  }));
  assert.equal(dashboardIconSizes.summary, dashboardIconSizes.kpi, 'dashboard summary icons should match the first KPI row');

  const scrollbarState = await page.evaluate(() => {
    const root = globalThis.document.documentElement;
    const nav = globalThis.document.querySelector('aside nav');
    const rootScrollBefore = root.scrollTop;
    root.scrollTop = 40;
    const rootCanScroll = root.scrollTop > rootScrollBefore;
    if (nav) nav.scrollTop = Math.min(40, nav.scrollHeight);
    return {
      rootScrollbar: globalThis.getComputedStyle(root, '::-webkit-scrollbar').display,
      navScrollbar: nav ? globalThis.getComputedStyle(nav, '::-webkit-scrollbar').display : null,
      navScrollbarWidth: nav ? globalThis.getComputedStyle(nav, '::-webkit-scrollbar').width : null,
      rootCanScroll,
      navCanScroll: Boolean(nav && nav.scrollTop > 0),
    };
  });
  assert.equal(scrollbarState.rootScrollbar, 'none', 'Chrome viewport scrollbar should be hidden');
  assert.notEqual(scrollbarState.navScrollbar, 'none', 'Chrome navigation scrollbar should remain visible');
  assert.notEqual(scrollbarState.navScrollbarWidth, '0px', 'Chrome navigation scrollbar should have visible width');
  assert.equal(scrollbarState.rootCanScroll, true, 'Page scrolling must remain available');
  assert.equal(scrollbarState.navCanScroll, true, 'Sidebar navigation scrolling must remain available');

  const input = page.locator('.nav-search input');
  const language = page.locator('.language-trigger');
  await input.focus();
  await page.locator('.nav-results').waitFor({ state: 'visible' });
  await page.locator('.header-title').click();
  await page.locator('.nav-results').waitFor({ state: 'hidden' });
  await input.focus();
  await page.locator('.nav-results').waitFor({ state: 'visible' });
  await input.press('Escape');
  await page.locator('.nav-results').waitFor({ state: 'hidden' });
  const expected = [
    { index: 1, placeholder: 'پاڼه ولټوئ…', direction: 'rtl' },
    { index: 2, placeholder: 'جستجوی صفحه…', direction: 'rtl' },
    { index: 0, placeholder: 'Find a page…', direction: 'ltr' },
  ];
  for (const item of expected) {
    await language.click();
    await page.getByRole('menuitemradio').nth(item.index).click();
    await page.waitForFunction(
      ({ placeholder, direction }) =>
        globalThis.document.querySelector('.nav-search input')?.getAttribute('placeholder') === placeholder &&
        globalThis.document.documentElement.getAttribute('dir') === direction,
      item,
    );
    assert.equal(await input.getAttribute('placeholder'), item.placeholder);
    assert.equal(await page.locator('html').getAttribute('dir'), item.direction);
  }
  assert.deepEqual(errors, []);
  console.log('Search QA passed: outside click and Escape close the dropdown; Pashto, Dari and English placeholders render correctly with RTL/LTR; no browser errors.');
} finally {
  await browser.close();
  vite?.kill();
}
