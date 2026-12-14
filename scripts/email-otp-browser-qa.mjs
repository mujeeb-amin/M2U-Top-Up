import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const chromePath = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const vitePath = fileURLToPath(new URL('../node_modules/vite/bin/vite.js', import.meta.url));
const frontendPath = fileURLToPath(new URL('../frontend/', import.meta.url));
const reservation = createServer();
await new Promise((resolve, reject) => { reservation.once('error', reject); reservation.listen(0, '127.0.0.1', resolve); });
const port = reservation.address().port;
await new Promise((resolve) => reservation.close(resolve));
const vite = spawn(process.execPath, [vitePath, '--host', '127.0.0.1', '--port', String(port), '--strictPort'], {
  cwd: frontendPath,
  env: { ...process.env, VITE_API_BASE_URL: '/api/v1' },
  stdio: ['ignore', 'ignore', 'pipe'],
});
let browser;
try {
  let ready = false;
  for (let attempt = 0; attempt < 80; attempt += 1) {
    if (vite.exitCode !== null) throw Error(`Vite exited early (${vite.exitCode}).`);
    try { if ((await fetch(`http://127.0.0.1:${port}/`)).ok) { ready = true; break; } } catch { /* server is starting */ }
    await sleep(250);
  }
  assert.ok(ready, 'Vite frontend should start for real browser QA.');
  browser = await chromium.launch({ executablePath: chromePath, headless: true, args: ['--no-first-run', '--disable-extensions'] });
  const context = await browser.newContext({ viewport: { width: 1440, height: 960 }, permissions: ['clipboard-read', 'clipboard-write'] });
  await context.addInitScript(() => {
    localStorage.setItem('m2u-topup.language', 'en');
    localStorage.setItem('m2u.theme.mode', 'dark');
    localStorage.setItem('m2u.theme', 'dark');
  });
  const page = await context.newPage();
  let loginCount = 0;
  let challengeCount = 0;
  let verifyCount = 0;
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace(/^.*\/api\/v1\//, '');
    if (path === 'branding') return route.fulfill({ json: { systemName: 'M2U & Top-Up', companyName: 'Afghan Power', logo: null } });
    if (path === 'display-preferences') return route.fulfill({ json: { defaultLanguage: 'en', numberFormat: 'latin', timeZone: 'Asia/Kabul', dateFormat: 'locale', hourCycle: '24', displayCurrency: 'AFN', currencyDisplay: 'code', decimalFormat: 'fixed', thousandsSeparator: true } });
    if (path === 'registration-status') return route.fulfill({ json: { enabled: false, requireApproval: false, passwordMinLength: 12 } });
    if (path === 'login') {
      loginCount += 1;
      challengeCount += 1;
      return route.fulfill({ status: 202, json: {
        emailOtpRequired: true, challenge: `challenge-${challengeCount}`, maskedEmail: 'a***@e***.test', purpose: 'LOGIN',
        expiresAt: new Date(Date.now() + 5 * 60_000).toISOString(), resendAt: new Date(Date.now() - 1_000).toISOString(),
      } });
    }
    if (path === 'login/verify-email-otp') {
      verifyCount += 1;
      return route.fulfill({ status: 401, json: { error: 'Invalid credentials' } });
    }
    if (path === 'login/resend-email-otp') {
      challengeCount += 1;
      return route.fulfill({ status: 202, json: {
        emailOtpRequired: true, challenge: `challenge-${challengeCount}`, maskedEmail: 'a***@e***.test', purpose: 'LOGIN',
        expiresAt: new Date(Date.now() + 5 * 60_000).toISOString(), resendAt: new Date(Date.now() - 1_000).toISOString(),
      } });
    }
    if (path === 'login/cancel-email-otp') return route.fulfill({ json: { cancelled: true } });
    return route.fulfill({ status: 200, json: {} });
  });

  await page.goto(`http://127.0.0.1:${port}/`);
  await page.getByRole('heading', { name: 'M2U & Top-Up' }).waitFor();
  assert.equal(await page.locator('html').getAttribute('dir'), 'ltr');
  assert.ok(await page.locator('html').evaluate((node) => node.classList.contains('dark')), 'Initial dark theme should be applied.');
  await page.locator('input[name="email"]').fill('admin@example.test');
  await page.locator('input[name="password"]').fill('test-password');
  await page.getByRole('button', { name: 'Sign in' }).click();
  const code = page.locator('input[name="code"]');
  await code.waitFor();
  assert.equal(await page.getByText('a***@e***.test').count(), 1, 'Recipient is masked in the UI.');
  assert.match(await page.getByText(/Code expires in/).textContent(), /\d:\d{2}/);
  assert.equal(await page.locator('input[name="code"]').getAttribute('dir'), 'ltr');

  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'OTP page has no horizontal overflow on mobile.');
  const box = await code.boundingBox();
  assert.ok(box && box.x >= 0 && box.x + box.width <= 390, 'Code input remains within the mobile viewport.');
  await page.setViewportSize({ width: 768, height: 1024 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'OTP page has no horizontal overflow on tablet.');
  await page.setViewportSize({ width: 1440, height: 960 });
  await page.getByRole('button', { name: 'Theme' }).click();
  assert.equal(await page.locator('html').evaluate((node) => node.classList.contains('dark')), false, 'Theme switch enters light mode.');
  await page.getByRole('button', { name: 'Theme' }).click();
  assert.equal(await page.locator('html').evaluate((node) => node.classList.contains('dark')), true, 'Theme switch returns to dark mode.');

  const languageTrigger = page.locator('.language-trigger');
  await languageTrigger.click();
  await page.getByRole('menuitemradio').nth(1).click();
  assert.equal(await page.locator('html').getAttribute('lang'), 'ps-AF');
  assert.equal(await page.locator('html').getAttribute('dir'), 'rtl');
  assert.equal(await code.getAttribute('dir'), 'ltr', 'Code input stays LTR in Pashto RTL layout.');
  await languageTrigger.click();
  await page.getByRole('menuitemradio').nth(2).click();
  assert.equal(await page.locator('html').getAttribute('lang'), 'fa-AF');
  assert.equal(await page.locator('html').getAttribute('dir'), 'rtl');
  assert.equal(await code.getAttribute('dir'), 'ltr', 'Code input stays LTR in Dari RTL layout.');
  await languageTrigger.click();
  await page.getByRole('menuitemradio').nth(0).click();
  assert.equal(await page.locator('html').getAttribute('lang'), 'en');

  await code.focus();
  for (const digit of '123456') {
    await page.keyboard.press(digit);
    assert.equal(await code.evaluate((node) => document.activeElement === node), true, `Focus remains on OTP input after ${digit}.`);
  }
  assert.equal(await code.inputValue(), '123456');
  await code.press('Control+A');
  await code.press('Control+C');
  await code.press('Backspace');
  await page.evaluate(() => navigator.clipboard.writeText('654321'));
  await code.press('Control+V');
  assert.equal(await code.inputValue(), '654321', 'Six-digit clipboard paste is accepted.');
  assert.equal(await code.evaluate((node) => document.activeElement === node), true, 'Focus remains after paste.');
  await code.press('Control+A');
  await code.press('Backspace');
  await page.keyboard.type('123456');
  assert.equal(await code.inputValue(), '123456', 'Keyboard entry works after deletion.');
  await page.getByRole('button', { name: 'Verify' }).click();
  await page.getByRole('alert').waitFor();
  assert.match(await page.getByRole('alert').innerText(), /verification code/i, 'OTP failures are distinguished from incorrect sign-in passwords');
  assert.equal(await code.count(), 1, 'Invalid OTP keeps the user on verification.');
  assert.equal(verifyCount, 1);

  await page.getByRole('button', { name: 'Resend code' }).click();
  await page.waitForFunction(() => document.querySelector('input[name="code"]')?.value === '');
  assert.equal(await code.inputValue(), '', 'Resending clears the previous code.');
  assert.equal(challengeCount, 2);
  await page.getByRole('button', { name: 'Back to login' }).click();
  await page.locator('input[name="email"]').waitFor();
  assert.equal(loginCount, 1);
  console.log('Email OTP browser QA passed: desktop/tablet/mobile layouts, English/Pashto/Dari, RTL/LTR code direction, light/dark themes, masked address, expiry/resend UI, continuous keyboard typing with per-key focus assertions, copy/paste, deletion, invalid code handling, resend reset and back-to-login.');
  await context.close();
} finally {
  if (browser) await browser.close();
  if (vite.exitCode === null) {
    vite.kill();
    await new Promise((resolve) => vite.once('exit', resolve));
  }
}
