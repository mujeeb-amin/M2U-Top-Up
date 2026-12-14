import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import process from 'node:process';

// Email delivery, challenge lifecycle and login enforcement are covered by
// security-isolated-qa.mjs. This helper focuses on policy and registration.
export async function verifySecurityAndRegistration({ db, request, session, admin, staff }) {
  const settings = 'system-settings';
  const post = (path, status, body, token) => request(path, status, token, body, 'POST');
  const save = (status, config, actor = admin) =>
    request(settings, status, actor.token, { ...config, password: actor.password });
  const aged = await session('ADMIN');
  const secured = await session('ADMIN');
  await db.query('UPDATE "Session" SET "createdAt" = $1 WHERE "userId" = $2',
    [new Date(Date.now() - 16 * 60_000).toISOString().slice(0, -1), aged.id]);
  await request('me', 200, aged.token);

  assert.equal((await request(settings, 200, admin.token)).requireAdminEmailOtp, true);
  await request(settings, 403, admin.token, { passwordMinLength: 16 });
  await save(403, { passwordMinLength: 16 }, { ...admin, password: 'incorrect password' });
  await save(403, { passwordMinLength: 16 }, staff);
  for (const invalid of [
    { passwordMinLength: 11 }, { sessionTimeoutMinutes: 481 }, { loginAttemptLimit: 11 },
    { requireAdminEmailOtp: false },
  ]) await save(400, invalid);
  const policy = { passwordMinLength: 16, sessionTimeoutMinutes: 15, loginAttemptLimit: 3, registrationRequiresApproval: true };
  const result = await save(200, policy);
  assert.equal(result.requireAdminEmailOtp, true);
  assert.ok(!Object.hasOwn(result, 'password'));
  const { rows: [persisted] } = await db.query('SELECT * FROM "SystemSettings" WHERE id = 1');
  for (const [key, value] of Object.entries(policy)) assert.equal(persisted[key], value);
  const { rows: [agedSession] } = await db.query('SELECT "expiresAt" FROM "Session" WHERE "userId" = $1', [aged.id]);
  assert.ok(agedSession.expiresAt < new Date(), 'shorter session policy expires existing sessions from their original creation time');
  await request('me', 401, aged.token);
  assert.deepEqual(await request('registration-status', 200), { enabled: true, requireApproval: true, passwordMinLength: 16 });

  const candidate = () => {
    const email = `${randomUUID()}@example.test`;
    return { name: 'QA registration', email, phone: '+93700123456', password: 'Isolated-qa-password!!', confirmPassword: 'Isolated-qa-password!!' };
  };
  const approved = candidate();
  const rejected = candidate();
  await post('register', 400, { ...candidate(), password: '123456789012', confirmPassword: '123456789012' });
  assert.equal((await post('register', 202, approved)).code, 'REGISTRATION_PENDING');
  assert.equal((await post('register', 202, rejected)).code, 'REGISTRATION_PENDING');
  await post('login', 401, approved);
  const pending = await request('registration-requests', 200, admin.token);
  assert.equal(pending.total, 2);
  assert.ok(pending.rows.every((row) => !Object.hasOwn(row, 'passwordHash')));
  const approval = `registration-requests/${pending.rows.find((row) => row.email === approved.email).id}/approve`;
  const rejection = `registration-requests/${pending.rows.find((row) => row.email === rejected.email).id}/reject`;
  await post(approval, 403, { password: staff.password }, staff.token);
  await post(approval, 403, {}, admin.token);
  assert.equal((await post(approval, 200, { password: admin.password }, admin.token)).registrationStatus, 'APPROVED');
  assert.equal((await post(rejection, 200, { password: admin.password }, admin.token)).registrationStatus, 'REJECTED');
  await post('login', 401, rejected);
  // The Email OTP integration suite proves ownership verification. Marking this
  // fixture as already verified keeps this helper scoped to registration RBAC.
  await db.query('UPDATE "User" SET "emailVerifiedAt" = now() WHERE email = $1', [approved.email]);
  const signedIn = await post('login', 200, approved);
  assert.equal(signedIn.user.role, 'SALES');
  assert.deepEqual(signedIn.user.permissions, []);
  await request(settings, 403, signedIn.token);

  assert.equal((await save(200, { requireEmailOtp: true }, secured)).requireEmailOtp, true);
  assert.equal((await save(200, { requireEmailOtp: false }, secured)).requireEmailOtp, false);
  await save(200, { registrationRequiresApproval: false, sessionTimeoutMinutes: 480 }, secured);
  await request('me', 401, aged.token);
  const immediate = candidate();
  assert.equal((await post('register', 202, immediate)).code, 'REGISTRATION_APPROVED');
  await db.query('UPDATE "User" SET "emailVerifiedAt" = now() WHERE email = $1', [immediate.email]);
  assert.equal((await post('login', 200, immediate)).user.role, 'SALES');
  process.env.REGISTRATION_REQUIRE_ADMIN_APPROVAL = 'true';
  assert.equal((await request('registration-status', 200)).requireApproval, true);
  process.env.PUBLIC_REGISTRATION_ENABLED = 'false';
  await post('register', 403, candidate());
  process.env.PUBLIC_REGISTRATION_ENABLED = 'true';
  await save(200, { publicRegistrationEnabled: false }, secured);
  await post('register', 403, candidate());
  await save(200, { publicRegistrationEnabled: true }, secured);
  const forced = candidate();
  assert.equal((await post('register', 202, forced)).code, 'REGISTRATION_PENDING');
  const forcePending = await request('registration-requests', 200, secured.token);
  const forceApproval = `registration-requests/${forcePending.rows.find((row) => row.email === forced.email).id}/approve`;
  await post(forceApproval, 403, { password: 'incorrect password' }, secured.token);
  assert.equal((await post(forceApproval, 200, { password: secured.password }, secured.token)).registrationStatus, 'APPROVED');

  const missing = { email: 'no-account@example.test', password: 'any incorrect password' };
  for (let attempt = 0; attempt < 3; attempt += 1) await post('login', 401, missing);
  await post('login', 429, missing);
  process.env.DEMO_MODE = 'true';
  process.env.DEMO_ALLOWED_EMAIL = secured.email;
  assert.equal((await request('registration-status', 200)).enabled, false);
  await post('register', 403, candidate());
  await save(403, { sessionTimeoutMinutes: 20 }, secured);
  await post(approval, 403, { password: secured.password }, secured.token);
  await post('users', 403, { ...candidate(), role: 'ADMIN' }, secured.token);
  const { rows: audit } = await db.query('SELECT action, reference FROM "AuditLog" WHERE action IN ($1, $2, $3)',
    ['UPDATE_SYSTEM_SETTINGS', 'APPROVE_REGISTRATION', 'REJECT_REGISTRATION']);
  assert.ok(audit.some((row) => row.action === 'APPROVE_REGISTRATION'));
  assert.ok(audit.some((row) => row.action === 'REJECT_REGISTRATION'));
  assert.ok(audit.every((row) => !row.reference.includes(admin.password) && !row.reference.includes(secured.password)));
}
