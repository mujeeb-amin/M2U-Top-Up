import assert from 'node:assert/strict';
import process from 'node:process';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { qaFetch } from './qa-loopback-http.mjs';

function mailboxFile(email) {
  assert.ok(process.env.QA_OTP_DIR, 'Private local QA mailbox required');
  assert.match(email, /^[^@\s]+@[^@\s]+\.test$/i);
  return join(process.env.QA_OTP_DIR, `${createHash('sha256').update(email.toLowerCase()).digest('hex')}.json`);
}

async function mailbox(email) {
  try { return JSON.parse(await readFile(mailboxFile(email), 'utf8')); } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

async function awaitDelivery(email, after) {
  const deadline = Date.now() + 15_000;
  do {
    const message = await mailbox(email);
    if (message?.deliveredAt > after && /^\d{6}$/.test(message.code)) return message.code;
    await delay(100);
  } while (Date.now() < deadline);
  throw Error('Local QA OTP delivery timed out');
}

async function awaitCooldown(email) {
  const previous = await mailbox(email);
  if (previous) await delay(Math.max(0, previous.deliveredAt + 61_000 - Date.now()));
}

export async function qaLogin(base, email, password) {
  await awaitCooldown(email);
  const after = Date.now() - 1;
  const challengeResponse = await qaFetch(`${base}/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }),
  });
  const challenge = await challengeResponse.json();
  assert.equal(challengeResponse.status, 202, `QA login challenge failed (${challengeResponse.status})`);
  assert.equal(challenge.emailOtpRequired, true);
  const code = await awaitDelivery(email, after);
  const verification = await qaFetch(`${base}/login/verify-email-otp`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ challenge: challenge.challenge, code }),
  });
  const result = await verification.json();
  assert.equal(verification.status, 200, `QA OTP verification failed (${verification.status})`);
  assert.match(result.token, /^[a-f0-9]{64}$/);
  return result;
}

export async function qaBrowserLogin(page, email, password) {
  await awaitCooldown(email);
  const after = Date.now() - 1;
  await page.locator('input[name="email"]').fill(email);
  await page.locator('.login input[name="password"]').fill(password);
  await page.locator('.login form button.primary').click();
  const codeInput = page.locator('.login input[name="code"]');
  await page.waitForFunction(() => Boolean(globalThis.document.querySelector('.login input[name="code"], .hero, .shell')), undefined, { timeout: 15_000 });
  if (!await codeInput.count()) return;
  await codeInput.fill(await awaitDelivery(email, after));
  try {
    await page.locator('.login form button.primary').click();
    await page.locator('.hero, .shell').first().waitFor({ timeout: 15_000 });
  }
  finally { if (await codeInput.count()) await codeInput.fill('').catch(() => {}); }
}
