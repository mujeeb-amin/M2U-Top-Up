import { randomBytes, scryptSync } from 'node:crypto';
import { normalizeEmail } from '../src/email-otp.js';
import { legacyMigrationRequired } from '../src/auth-state.js';
import { prisma } from '../src/infrastructure/database/prisma.js';

const usage = 'Usage: node backend/scripts/admin-provisioning.mjs (--provision <email> <name> | --recover <email> | --migrate-legacy <email>) --confirm-target <database-name> [--confirm-identity-and-mailbox] [--new-email <email>]';
const args = process.argv.slice(2);
const mode = args[0];
const email = normalizeEmail(args[1]);
const newEmailIndex = args.indexOf('--new-email');
const newEmail = newEmailIndex >= 0 ? normalizeEmail(args[newEmailIndex + 1]) : null;
const name = mode === '--provision' ? args[2]?.trim() : undefined;
const targetIndex = args.indexOf('--confirm-target');
const confirmedTarget = targetIndex >= 0 ? args[targetIndex + 1] : '';

function databaseNameFromUrl(value) {
  try {
    const url = new URL(value);
    if (!['postgres:', 'postgresql:'].includes(url.protocol)) return '';
    return decodeURIComponent(url.pathname.replace(/^\//, ''));
  } catch {
    return '';
  }
}

function generatedPassword() {
  return randomBytes(32).toString('base64url');
}

function passwordHash(password) {
  const salt = randomBytes(16).toString('hex');
  return `${salt}:${scryptSync(password, salt, 64).toString('hex')}`;
}

if (!['--provision', '--recover', '--migrate-legacy'].includes(mode) || !email ||
    (mode === '--provision' && (!name || name.length > 160)) ||
    (mode !== '--provision' && !args.includes('--confirm-identity-and-mailbox')) ||
    (newEmailIndex >= 0 && (!newEmail || mode === '--provision')) ||
    !confirmedTarget || confirmedTarget !== databaseNameFromUrl(process.env.DATABASE_URL)) {
  console.error(usage);
  await prisma.$disconnect();
  process.exitCode = 2;
} else {
  const password = generatedPassword();
  try {
    const result = await prisma.$transaction(async (tx) => {
      const actual = await tx.$queryRaw`SELECT current_database() AS name`;
      if (actual[0]?.name !== confirmedTarget) throw Error('Connected database does not match the confirmed target.');
      // The lock function returns PostgreSQL `void`, which Prisma's typed raw
      // query decoder cannot deserialize. The IS NULL expression returns bool
      // while still acquiring the transaction-scoped lock.
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext('m2u:first-administrator-provisioning')) IS NULL AS acquired`;

      if (mode === '--provision') {
        const existingAdmins = await tx.user.count({ where: { role: 'ADMIN' } });
        if (existingAdmins) throw Error('Administrator provisioning is one-time and an administrator already exists.');
        const existingUser = await tx.user.findUnique({ where: { email } });
        if (existingUser) throw Error('The requested email is already in use.');
        const admin = await tx.user.create({
          data: {
            name,
            email,
            passwordHash: passwordHash(password),
            role: 'ADMIN',
            permissions: [],
            permissionsConfigured: true,
            active: true,
            registrationStatus: 'APPROVED',
          },
        });
        await tx.systemSettings.upsert({
          where: { id: 1 },
          update: { publicRegistrationEnabled: false, requireAdminEmailOtp: true },
          create: { id: 1, publicRegistrationEnabled: false, requireAdminEmailOtp: true },
        });
        await tx.auditLog.create({
          data: { actorId: 'SYSTEM:offline-provisioning', action: 'FIRST_ADMIN_PROVISIONED', reference: admin.id },
        });
        return { userId: admin.id, action: 'provisioned' };
      }

      const admin = await tx.user.findUnique({ where: { email } });
      if (!admin?.active || admin.registrationStatus !== 'APPROVED' ||
          (mode === '--recover' && admin.role !== 'ADMIN') ||
          (mode === '--migrate-legacy' && !legacyMigrationRequired(admin)))
        throw Error('No eligible active account exists with that email.');
      if (newEmail && newEmail !== admin.email && await tx.user.findUnique({ where: { email: newEmail } }))
        throw Error('The requested email is already in use.');
      await tx.user.update({
        where: { id: admin.id },
        data: {
          passwordHash: passwordHash(password),
          email: newEmail ?? admin.email,
          emailVerifiedAt: null,
          legacyTotpSecret: null,
          legacyTotpPendingSecret: null,
          legacyTotpPendingAt: null,
          legacyTotpLastStep: -1n,
          legacyTotpRecoveryHashes: [],
        },
      });
      await tx.session.deleteMany({ where: { userId: admin.id } });
      await tx.loginChallenge.deleteMany({ where: { userId: admin.id } });
      await tx.auditLog.create({
        data: { actorId: 'SYSTEM:offline-recovery', action: mode === '--migrate-legacy' ? 'LEGACY_OTP_MIGRATION_AUTHORIZED' : 'ADMIN_EMAIL_OTP_RECOVERY_STARTED', reference: admin.id },
      });
      return { userId: admin.id, action: mode === '--migrate-legacy' ? 'migration-authorized' : 'recovery-started' };
    }, { isolationLevel: 'Serializable' });
    // This generated credential is displayed once. It is never stored in logs or the database in plaintext.
    console.log(JSON.stringify({ ...result, email: newEmail ?? email, temporaryPassword: password }));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
}
