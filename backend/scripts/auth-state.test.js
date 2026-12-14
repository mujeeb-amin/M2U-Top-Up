import test from 'node:test';
import assert from 'node:assert/strict';
import { authStateFingerprint, packOtpProof, unpackOtpProof, challengeUsable, legacyMigrationRequired } from '../src/auth-state.js';
import { emailOtpHmac, emailOtpMatches } from '../src/email-otp.js';

const user = { id: 'user-1', email: 'user@example.test', passwordHash: 'fixture', role: 'ADMIN',
  active: true, registrationStatus: 'APPROVED', updatedAt: new Date(0), permissions: [] };
const key = 'a'.repeat(64);
test('OTP proof is bound to current account and exact email-change session', () => {
  const state = authStateFingerprint(user, 'session-1');
  const context = { challengeHash: 'fixture', userId: user.id, recipient: user.email, purpose: 'EMAIL_CHANGE_OLD', state };
  const digest = emailOtpHmac({ ...context, code: '123456' }, key);
  const proof = packOtpProof(state, digest);
  assert.equal(unpackOtpProof(proof, state), digest);
  assert.equal(unpackOtpProof(digest, state), null, 'Old-format challenge must fail closed');
  for (const changed of [{ passwordHash: 'new' }, { email: 'new@example.test' }, { role: 'SALES' }, { active: false }, { updatedAt: new Date(1) }])
    assert.equal(unpackOtpProof(proof, authStateFingerprint({ ...user, ...changed }, 'session-1')), null);
  assert.equal(unpackOtpProof(proof, authStateFingerprint(user, 'session-2')), null);
  assert.equal(emailOtpMatches(digest, '123456', { ...context, purpose: 'EMAIL_CHANGE_NEW' }, key), false);
});
test('challenge lifetime, IP and attempt limits apply even to resends', () => {
  const row = { purpose: 'LOGIN', ip: '127.0.0.1', attempts: 0, createdAt: new Date(0), expiresAt: new Date(300000) };
  assert.ok(challengeUsable(row, 299999, row.ip));
  assert.equal(challengeUsable(row, 300000, row.ip), false);
  assert.ok(challengeUsable(row, 300000, row.ip, { resend: true }));
  assert.equal(challengeUsable(row, 900000, row.ip, { resend: true }), false);
  assert.equal(challengeUsable({ ...row, attempts: 5 }, 1, row.ip, { resend: true }), false);
  assert.equal(challengeUsable(row, 1, 'other'), false);
  assert.equal(challengeUsable({ ...row, purpose: 'EMAIL_CHANGE' }, 1, row.ip), false);
});
test('legacy active factors require independently authorized migration', () => {
  assert.equal(legacyMigrationRequired(user), false);
  assert.equal(legacyMigrationRequired({ ...user, legacyTotpSecret: 'encrypted' }), true);
  assert.equal(legacyMigrationRequired({ ...user, legacyTotpRecoveryHashes: ['hash'] }), true);
});
