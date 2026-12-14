import { qaLogin, qaBrowserLogin } from './qa-email-otp.mjs';
import { qaFetch, assertQaDatabaseEnvironment } from './qa-loopback-http.mjs';
/* global URL, process, setTimeout, document, console */
import { randomBytes, randomUUID } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { mkdir, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import dotenv from 'dotenv';
import { chromium } from 'playwright';

dotenv.config({ path: fileURLToPath(new URL('../.env', import.meta.url)) });
assertQaDatabaseEnvironment(process.env);
const root = fileURLToPath(new URL('../', import.meta.url));
const { Client } = createRequire(import.meta.url)('pg');
const name = `m2u_qa_codex_${randomUUID().slice(0, 8)}`;
const maintenance = new URL(process.env.DATABASE_URL);
maintenance.pathname = '/postgres';
const pg = new Client({ connectionString: maintenance.toString() });
await pg.connect();
await pg.query(`CREATE DATABASE "${name}"`);
await pg.end();
const url = new URL(process.env.DATABASE_URL);
url.pathname = `/${name}`;
const password = `${randomBytes(20).toString('hex')}Q!`;
const email = `archive-${randomUUID()}@qa.test`;
const env = {
  ...process.env,
  DATABASE_URL: url.toString(), DATABASE_URL_UNPOOLED: url.toString(),
  PORT: '4010',
  FRONTEND_ORIGIN: 'http://127.0.0.1:5173',
  VITE_API_BASE_URL: 'http://127.0.0.1:4010/api/v1',
  EMAIL_OTP_HMAC_KEY: randomBytes(32).toString('hex'),
};
process.env.DATABASE_URL = url.toString();
process.env.DATABASE_URL_UNPOOLED = url.toString();
function run(command) {
  const r = spawnSync('cmd.exe', ['/d', '/s', '/c', command], {
    cwd: root,
    env,
    stdio: 'inherit',
  });
  if (r.status !== 0) throw Error(`${command} failed`);
}
run(
  'npm.cmd exec --workspace backend -- prisma migrate deploy --config prisma7.config.ts',
);
run('npm.cmd run db:generate --workspace backend');
run('npm.cmd run build --workspace frontend');
const { passwordHash } = await import('../backend/src/business.js');
const { prisma } =
  await import('../backend/src/infrastructure/database/prisma.js');
await prisma.user.create({
  data: {
    email,
    name: 'QA admin',
    role: 'ADMIN',
    active: true,
    passwordHash: passwordHash(password),
  },
});
const api = spawn(process.execPath, ['backend/src/server.js'], {
  cwd: root,
  env,
  stdio: 'ignore',
});
const web = spawn(
  process.execPath,
  [
    '../node_modules/vite/bin/vite.js',
    'preview',
    '--host',
    '127.0.0.1',
    '--port',
    '5173',
  ],
  {
    cwd: fileURLToPath(new URL('../frontend/', import.meta.url)),
    env,
    stdio: 'ignore',
  },
);
let browser, context, page;
const log = [];
try {
  for (const address of [
    'http://127.0.0.1:4010/api/v1/health',
    'http://127.0.0.1:5173/',
  ]) {
    const deadline = Date.now() + 20000;
    for (;;) {
      try {
        if ((await qaFetch(address)).ok) break;
      } catch {
        /* Service is starting. */
      }
      if (Date.now() > deadline) throw Error(`Service not ready: ${address}`);
      await new Promise((r) => setTimeout(r, 100));
    }
  }
  const login = await qaLogin('http://127.0.0.1:4010/api/v1', email, password);
  async function req(method, path, body) {
    const res = await qaFetch(`http://127.0.0.1:4010/api/v1/${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${login.token}`,
        'Content-Type': 'application/json',
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const result = await res.json();
    assert(res.ok, JSON.stringify(result));
    return result;
  }
  const employee = await req('POST', 'employees', {
    name: `QA employee ${randomUUID()}`,
    phone: '0700000013',
    salary: '50',
  });
  browser = await chromium.launch({
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: true,
  });
  context = await browser.newContext({
    viewport: { width: 1920, height: 1080 },
  });
  await context.tracing.start({
    screenshots: true,
    snapshots: true,
    sources: true,
  });
  page = await context.newPage();
  page.on('console', (msg) => log.push(`console ${msg.type()} ${msg.text()}`));
  page.on('pageerror', (e) => log.push(`pageerror ${e.stack}`));
  page.on('request', (r) => {
    if (r.url().includes('/api/v1/'))
      log.push(`request ${r.method()} ${r.url()}`);
  });
  page.on('response', (r) => {
    if (r.url().includes('/api/v1/'))
      log.push(`response ${r.status()} ${r.request().method()} ${r.url()}`);
  });
  await page.goto('http://127.0.0.1:5173/');
  await qaBrowserLogin(page, email, password);
  await page.locator('.hero').waitFor();
  await page.locator('aside nav button[title="Employees"]').click();
  await page.locator('.table-search input').fill(employee.name);
  const row = page.getByRole('row').filter({ hasText: employee.name });
  await row.getByRole('button', { name: 'Edit', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog
    .locator('form input')
    .first()
    .fill(employee.name + ' edited');
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await dialog.waitFor({ state: 'detached' });
  assert.equal(
    (await prisma.employee.findUniqueOrThrow({ where: { id: employee.id } }))
      .name,
    employee.name + ' edited',
  );
  await context.tracing.stop();
  console.log(`PASS archive restore archive ${name} employee ${employee.id}`);
} catch (e) {
  await mkdir('qa-artifacts', { recursive: true });
  if (page) {
    await page.screenshot({
      path: 'qa-artifacts/edit-failure.png',
      fullPage: true,
    });
    const state = await page.evaluate(() => ({
      dialogs: [...document.querySelectorAll('dialog')].map((d) => ({
        open: d.open,
        html: d.outerHTML,
      })),
      rows: [...document.querySelectorAll('tbody tr')].map((r) => ({
        text: r.innerText,
        buttons: [...r.querySelectorAll('button')].map((b) => ({
          label: b.getAttribute('aria-label') || b.textContent,
          disabled: b.disabled,
          html: b.outerHTML,
        })),
      })),
      alerts: [...document.querySelectorAll('[role=alert]')].map(
        (n) => n.textContent,
      ),
    }));
    log.push(`DOM ${JSON.stringify(state)}`);
  }
  if (context)
    await context.tracing.stop({ path: 'qa-artifacts/edit-trace.zip' });
  await writeFile('qa-artifacts/edit-log.txt', log.join('\n'));
  throw e;
} finally {
  if (browser) await browser.close();
  api.kill();
  web.kill();
  await prisma.$disconnect();
}
