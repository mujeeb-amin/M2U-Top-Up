import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  assertEmailOtpConfiguration,
  buildEmailOtpMessage,
  emailOtpHmac,
  emailOtpMatches,
  generateEmailOtp,
  normalizeEmail,
} from '../src/email-otp.js';

const key = 'a'.repeat(64);
const context = { challengeHash: 'challenge-hash', userId: 'user-1', recipient: 'owner@example.test', purpose: 'LOGIN' };

test('Email OTP generation, keyed HMAC and challenge binding', () => {
  const code = generateEmailOtp();
  assert.match(code, /^\d{6}$/);
  const stored = emailOtpHmac({ ...context, code }, key);
  assert.match(stored, /^[a-f0-9]{64}$/);
  assert.ok(emailOtpMatches(stored, code, context, key));
  assert.equal(emailOtpMatches(stored, code === '000000' ? '000001' : '000000', context, key), false);
  assert.equal(emailOtpMatches(stored, code, { ...context, purpose: 'EMAIL_CHANGE' }, key), false);
  assert.throws(() => emailOtpHmac({ ...context, code }, 'invalid-key'));
});

test('SMTP configuration requires secure provider settings and a backend HMAC key', () => {
  const base = {
    EMAIL_OTP_HMAC_KEY: key,
    SMTP_HOST: 'smtp.example.test', SMTP_USER: 'mailer', SMTP_PASSWORD: 'secret', SMTP_FROM: 'M2U <noreply@example.test>',
  };
  assert.doesNotThrow(() => assertEmailOtpConfiguration({ ...base, SMTP_PORT: '465', SMTP_SECURE: 'true' }));
  assert.doesNotThrow(() => assertEmailOtpConfiguration({ ...base, SMTP_PORT: '587', SMTP_SECURE: 'false' }));
  assert.throws(() => assertEmailOtpConfiguration({ ...base, SMTP_PORT: '25', SMTP_SECURE: 'false' }));
  assert.throws(() => assertEmailOtpConfiguration({ ...base, SMTP_PORT: '587', SMTP_SECURE: 'true' }));
  assert.throws(() => assertEmailOtpConfiguration({ ...base, EMAIL_OTP_HMAC_KEY: '', SMTP_PORT: '587', SMTP_SECURE: 'false' }));
  assert.throws(() => assertEmailOtpConfiguration({ ...base, SMTP_PORT: '587', SMTP_SECURE: 'false', SMTP_PASSWORD: '' }));
});

test('branded OTP email copy is localized and keeps the code LTR', () => {
  const code = '012345';
  for (const language of ['en', 'ps-AF', 'fa-AF']) {
    const message = buildEmailOtpMessage({ code, language });
    assert.ok(message.subject.length > 5);
    assert.ok(message.text.includes(code));
    assert.match(message.html, /dir="rtl"|dir="ltr"/);
    assert.match(message.html, new RegExp(`<div dir="ltr"[^>]*>${code}<\\/div>`));
  }
});

test('mailbox normalization rejects address lists, display names, control characters and malformed domains', () => {
  assert.equal(normalizeEmail(' Owner+tag@Example.Test '), 'owner+tag@example.test');
  for (const value of ['a@example.test,b', 'a@example.test; b', 'Name <a@example.test>', 'a@example.test\r\nBcc: b@example.test', 'a@-example.test', 'a..b@example.test', 'a@localhost', null])
    assert.equal(normalizeEmail(value), null);
});

test('email template escapes branding and rejects invalid code or language markup', () => {
  const result = buildEmailOtpMessage({ code: '123456', language: '"><img src=x>', systemName: '<b>Example & Co</b>' });
  assert.match(result.html, /lang="en"/);
  assert.ok(result.html.includes('&lt;b&gt;Example &amp; Co&lt;/b&gt;'));
  assert.throws(() => buildEmailOtpMessage({ code: '<script>' }));
});
