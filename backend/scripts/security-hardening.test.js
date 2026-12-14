import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { afterEach, test } from 'node:test';
import { createApp } from '../src/create-app.js';
import { readSecuritySettings, registrationStatus } from '../src/system-settings.js';
import { assertEmailOtpConfiguration, emailOtpHmac, emailOtpMatches } from '../src/email-otp.js';

const keys = [
  'NODE_ENV',
  'VERCEL',
  'EMAIL_OTP_HMAC_KEY',
  'SMTP_HOST',
  'SMTP_PORT',
  'SMTP_SECURE',
  'SMTP_USER',
  'SMTP_PASSWORD',
  'SMTP_FROM',
  'FRONTEND_ORIGIN',
  'PUBLIC_REGISTRATION_ENABLED',
  'REGISTRATION_REQUIRE_ADMIN_APPROVAL',
];
const original = new Map(keys.map((key) => [key, process.env[key]]));

afterEach(() => {
  for (const [key, value] of original) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

test('production disables public registration and always requires administrator Email OTP', async () => {
  process.env.NODE_ENV = 'production';
  delete process.env.VERCEL;
  delete process.env.PUBLIC_REGISTRATION_ENABLED;
  delete process.env.REGISTRATION_REQUIRE_ADMIN_APPROVAL;
  const row = {
    passwordMinLength: 12,
    sessionTimeoutMinutes: 60,
    loginAttemptLimit: 5,
    requireAdminEmailOtp: false,
    requireEmailOtp: false,
    publicRegistrationEnabled: true,
    registrationRequiresApproval: null,
  };
  const settings = await readSecuritySettings({
    systemSettings: { findUnique: async () => row },
  });
  assert.equal(settings.requireAdminEmailOtp, true);
  assert.deepEqual(registrationStatus(row), {
    enabled: false,
    requireApproval: true,
    registrationBlockedByEnvironment: true,
    approvalRequiredByEnvironment: false,
  });

  process.env.PUBLIC_REGISTRATION_ENABLED = 'true';
  assert.equal(registrationStatus(row).enabled, true);
  assert.equal(registrationStatus(row).requireApproval, true);
});

test('Email OTP remains mandatory for administrators in every environment; other-user policy is configurable', async () => {
  process.env.NODE_ENV = 'development';
  delete process.env.VERCEL;
  delete process.env.PUBLIC_REGISTRATION_ENABLED;
  const row = {
    passwordMinLength: 12,
    sessionTimeoutMinutes: 60,
    loginAttemptLimit: 5,
    requireAdminEmailOtp: false,
    requireEmailOtp: true,
    publicRegistrationEnabled: true,
    registrationRequiresApproval: null,
  };
  const settings = await readSecuritySettings({
    systemSettings: { findUnique: async () => row },
  });
  assert.equal(settings.requireAdminEmailOtp, true);
  assert.equal(settings.requireEmailOtp, true);
  assert.equal(registrationStatus(row).enabled, true);
});

test('production API fails closed without email OTP configuration and emits security headers', async () => {
  process.env.NODE_ENV = 'production';
  delete process.env.VERCEL;
  delete process.env.FRONTEND_ORIGIN;
  delete process.env.EMAIL_OTP_HMAC_KEY;
  assert.throws(() => createApp(null), /EMAIL_OTP_HMAC_KEY/);
  process.env.EMAIL_OTP_HMAC_KEY = randomBytes(32).toString('hex');
  process.env.SMTP_HOST = 'smtp.example.test';
  process.env.SMTP_PORT = '465';
  process.env.SMTP_SECURE = 'true';
  process.env.SMTP_USER = 'qa';
  process.env.SMTP_PASSWORD = 'qa';
  process.env.SMTP_FROM = 'M2U QA <qa@example.test>';
  assertEmailOtpConfiguration();
  const app = createApp(null);
  const server = app.listen(0, '127.0.0.1');
  try {
    await new Promise((resolve, reject) => {
      server.once('listening', resolve);
      server.once('error', reject);
    });
    const address = server.address();
    const response = await fetch(`http://127.0.0.1:${address.port}/api/v1/health`);
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-security-policy'), /default-src 'none'/);
    assert.equal(response.headers.get('x-frame-options'), 'DENY');
    assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(response.headers.get('strict-transport-security'), 'max-age=31536000; includeSubDomains');
    assert.match(response.headers.get('cache-control'), /no-store/);
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});

test('Email OTPs use keyed HMACs and compare in constant time', () => {
  const key = randomBytes(32).toString('hex');
  const context = { challengeHash: 'a'.repeat(64), userId: 'user-1', recipient: 'user@example.test', purpose: 'LOGIN' };
  const digest = emailOtpHmac({ ...context, code: '012345' }, key);
  assert.match(digest, /^[a-f0-9]{64}$/);
  assert.equal(emailOtpMatches(digest, '012345', context, key), true);
  assert.equal(emailOtpMatches(digest, '012346', context, key), false);
  assert.equal(emailOtpMatches(digest, '012345', context, randomBytes(32).toString('hex')), false);
});
