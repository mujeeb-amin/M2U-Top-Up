import { createHash, timingSafeEqual } from 'node:crypto';

export const loginPurposes = ['LOGIN', 'VERIFY_EMAIL'];
export const changePurposes = ['EMAIL_CHANGE_OLD', 'EMAIL_CHANGE_NEW'];
export const challengePurposes = [...loginPurposes, ...changePurposes];
export const OTP_LIFETIME_MS = 5 * 60_000;
export const CHALLENGE_LIFETIME_MS = 15 * 60_000;

export function legacyMigrationRequired(user) {
  return Boolean(user?.legacyTotpSecret || user?.legacyTotpRecoveryHashes?.length);
}

// Bind a challenge to the account state and, for email changes, the exact
// authenticated session. No password hash or session identifier is persisted
// in the proof itself. Old-format challenges fail closed.
export function authStateFingerprint(user, sessionId = '') {
  return createHash('sha256').update(JSON.stringify([
    user.id, user.email, user.passwordHash, user.role, user.active,
    user.registrationStatus, user.updatedAt, user.emailVerifiedAt,
    user.branchId, user.agencyId, user.employeeId, user.permissions,
    user.permissionsConfigured, legacyMigrationRequired(user), sessionId,
  ])).digest('hex');
}

export function packOtpProof(state, digest) {
  if (!/^[a-f0-9]{64}$/.test(state) || !/^[a-f0-9]{64}$/.test(digest))
    throw new Error('Invalid OTP proof');
  return `v1.${state}.${digest}`;
}

export function unpackOtpProof(value, state) {
  const match = /^v1\.([a-f0-9]{64})\.([a-f0-9]{64})$/.exec(value ?? '');
  if (!match || !/^[a-f0-9]{64}$/.test(state) ||
      !timingSafeEqual(Buffer.from(match[1], 'hex'), Buffer.from(state, 'hex'))) return null;
  return match[2];
}

export function challengeUsable(challenge, now, ip, { resend = false } = {}) {
  if (!challenge || !challengePurposes.includes(challenge.purpose) ||
      challenge.ip !== ip || challenge.attempts >= 5 ||
      +challenge.createdAt + CHALLENGE_LIFETIME_MS <= now) return false;
  return resend || +challenge.expiresAt > now;
}
