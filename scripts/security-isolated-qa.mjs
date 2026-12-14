import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import pg from 'pg';
import { SMTPServer } from 'smtp-server';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
dotenv.config({ path: join(root, '.env') });
if (!process.env.QA_MAINTENANCE_URL) throw Error('Set QA_MAINTENANCE_URL explicitly to a disposable loopback PostgreSQL cluster /postgres; the application database is never used as a default.');
const maintenanceUrl = new URL(process.env.QA_MAINTENANCE_URL);
if (!['postgres:', 'postgresql:'].includes(maintenanceUrl.protocol) ||
    !['127.0.0.1', '::1'].includes(maintenanceUrl.hostname.replace(/^\[|\]$/g, '')) ||
    maintenanceUrl.pathname !== '/postgres' || maintenanceUrl.search || maintenanceUrl.hash ||
    !maintenanceUrl.username || !maintenanceUrl.port)
  throw Error('QA_MAINTENANCE_URL must be an explicit loopback /postgres URL without query parameters.');
if (process.env.QA_DATABASE_NAME || process.env.QA_DB_NAME)
  throw Error('QA database name overrides are disabled; the harness always creates a fresh database.');

for (const [label, value] of [['DATABASE_URL', process.env.DATABASE_URL], ['DATABASE_URL_UNPOOLED', process.env.DATABASE_URL_UNPOOLED]]) {
  if (!value) continue;
  let parsed;
  try { parsed = new URL(value); } catch { throw Error(`${label} is invalid; refusing database QA.`); }
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!['localhost', '127.0.0.1', '::1'].includes(host) || /neon/i.test(`${host}${parsed.pathname}`))
    throw Error(`${label} must use loopback PostgreSQL; remote databases are blocked.`);
  if (!['postgres:', 'postgresql:'].includes(parsed.protocol))
    throw Error(`${label} must use PostgreSQL; refusing database QA.`);
}

const databaseName = `m2u_security_qa_${randomUUID().replaceAll('-', '').slice(0, 12)}`;
if (!/^m2u_security_qa_[a-f0-9]{12}$/.test(databaseName) || databaseName === 'm2u_topup')
  throw Error('Generated QA database name failed the isolation guard.');
const adminUrl = new URL(maintenanceUrl);
adminUrl.pathname = '/postgres';
if (!['localhost', '127.0.0.1', '::1'].includes(adminUrl.hostname.toLowerCase().replace(/^\[|\]$/g, '')))
  throw Error('Maintenance connection is not loopback; refusing database QA.');

const { Client } = pg;
const admin = new Client({ connectionString: adminUrl.toString() });
await admin.connect();
try {
  const current = await admin.query('SELECT current_database() AS name');
  if (current.rows[0]?.name !== 'postgres') throw Error('Maintenance connection is not on postgres; refusing database QA.');
  const collision = await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [databaseName]);
  if (collision.rowCount) throw Error('Fresh QA database name already exists; refusing to reuse it.');
  await admin.query(`CREATE DATABASE "${databaseName}"`);
} finally {
  await admin.end();
}

const qaUrl = new URL(maintenanceUrl);
qaUrl.pathname = `/${databaseName}`;
process.env.DATABASE_URL = qaUrl.toString();
process.env.DATABASE_URL_UNPOOLED = qaUrl.toString();
process.env.NODE_ENV = 'production';
delete process.env.VERCEL;
delete process.env.DEMO_MODE;
delete process.env.DEMO_ALLOWED_EMAIL;
delete process.env.PUBLIC_REGISTRATION_ENABLED;
delete process.env.REGISTRATION_REQUIRE_ADMIN_APPROVAL;
delete process.env.BACKUP_DATABASE_URL;
process.env.EMAIL_OTP_HMAC_KEY = randomBytes(32).toString('hex');
process.env.SMTP_HOST = 'smtp.test.invalid';
process.env.SMTP_PORT = '465';
process.env.SMTP_SECURE = 'true';
process.env.SMTP_USER = 'qa-user';
process.env.SMTP_PASSWORD = 'qa-password';
process.env.SMTP_FROM = 'M2U & Top-Up <no-reply@example.test>';
delete process.env.FRONTEND_ORIGIN;
let prisma;
let pool;
let server;
let databaseDropped = false;
const backupDirectory = await mkdtemp(join(root, '.security-qa-backup-'));
process.env.BACKUP_DIR = backupDirectory;
let restoredName;
let migrationFixtureName;
let smtpServer;
const smtpMessages = [];
let deliveryFailure = false;
async function cleanupQaDatabase() {
  if (smtpServer) await new Promise((resolveClose) => smtpServer.close(() => resolveClose()));
  if (server) await new Promise((resolveClose) => server.close(() => resolveClose()));
  if (prisma) await prisma.$disconnect().catch(() => {});
  if (pool) await pool.end().catch(() => {});
  const cleanup = new Client({ connectionString: adminUrl.toString() });
  await cleanup.connect();
  try {
    const current = await cleanup.query('SELECT current_database() AS name');
    if (current.rows[0]?.name !== 'postgres') throw Error('Cleanup connection is not on postgres; refusing QA database removal.');
    if (restoredName) {
      if (!/^m2u_restore_[a-f0-9]{20}$/.test(restoredName)) throw Error('Unsafe restore database name; refusing cleanup.');
      const activeRestore = await cleanup.query('SELECT count(*)::int AS count FROM pg_stat_activity WHERE datname = $1', [restoredName]);
      if (activeRestore.rows[0]?.count) throw Error('Active restore connections remain; refusing cleanup.');
      await cleanup.query(`DROP DATABASE "${restoredName}"`);
    }
    if (migrationFixtureName) {
      if (!/^m2u_email_otp_migqa_[a-f0-9]{12}$/.test(migrationFixtureName)) throw Error('Unsafe migration fixture database name; refusing cleanup.');
      const fixtureSessions = await cleanup.query('SELECT count(*)::int AS count FROM pg_stat_activity WHERE datname = $1', [migrationFixtureName]);
      if (fixtureSessions.rows[0]?.count) throw Error('Active migration fixture connections remain; refusing cleanup.');
      await cleanup.query(`DROP DATABASE "${migrationFixtureName}"`);
    }
    const sessions = await cleanup.query(
      'SELECT count(*)::int AS count FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()',
      [databaseName],
    );
    if (sessions.rows[0]?.count) throw Error('Active QA connections remain; refusing to force-drop the isolated database.');
    await cleanup.query(`DROP DATABASE "${databaseName}"`);
    const remaining = await cleanup.query('SELECT 1 FROM pg_database WHERE datname = $1', [databaseName]);
    assert.equal(remaining.rowCount, 0, 'Isolated QA database cleanup should be verified.');
    databaseDropped = true;
  } finally {
    await cleanup.end();
    await rm(backupDirectory, { recursive: true, force: true });
  }
}
try {
const qaClient = new Client({ connectionString: qaUrl.toString() });
await qaClient.connect();
try {
  const current = await qaClient.query('SELECT current_database() AS name');
  if (current.rows[0]?.name !== databaseName) throw Error('Direct QA connection failed database isolation verification.');
} finally {
  await qaClient.end();
}

// Apply only the new migration to a tiny isolated snapshot of the pre-Email-OTP
// schema, verifying that historical TOTP data remains inert and sessions die.
migrationFixtureName = `m2u_email_otp_migqa_${randomUUID().replaceAll('-', '').slice(0, 12)}`;
if (!/^m2u_email_otp_migqa_[a-f0-9]{12}$/.test(migrationFixtureName))
  throw Error('Migration fixture name failed its isolation guard.');
const fixtureAdmin = new Client({ connectionString: adminUrl.toString() });
await fixtureAdmin.connect();
try {
  const current = await fixtureAdmin.query('SELECT current_database() AS name');
  if (current.rows[0]?.name !== 'postgres') throw Error('Migration fixture admin connection is not on postgres.');
  const collision = await fixtureAdmin.query('SELECT 1 FROM pg_database WHERE datname = $1', [migrationFixtureName]);
  if (collision.rowCount) {
    migrationFixtureName = undefined;
    throw Error('Migration fixture collision; refusing to reuse or delete an existing database.');
  }
  await fixtureAdmin.query(`CREATE DATABASE "${migrationFixtureName}"`);
} finally { await fixtureAdmin.end(); }
const fixtureUrl = new URL(adminUrl);
fixtureUrl.pathname = `/${migrationFixtureName}`;
const fixture = new Client({ connectionString: fixtureUrl.toString() });
await fixture.connect();
try {
  await fixture.query(`
    CREATE TABLE "User" ("id" TEXT PRIMARY KEY, "totpSecret" TEXT, "totpPendingSecret" TEXT,
      "totpPendingAt" TIMESTAMP(3), "totpLastStep" BIGINT NOT NULL DEFAULT -1,
      "totpRecoveryHashes" TEXT[] NOT NULL DEFAULT '{}');
    CREATE TABLE "SystemSettings" ("id" INTEGER PRIMARY KEY, "requireAdminFactor" BOOLEAN NOT NULL DEFAULT false);
    CREATE TABLE "Session" ("tokenHash" TEXT PRIMARY KEY);
    CREATE TABLE "LoginChallenge" ("tokenHash" TEXT PRIMARY KEY);
    INSERT INTO "User" ("id", "totpSecret", "totpRecoveryHashes") VALUES ('legacy-admin', 'encrypted-legacy-secret', ARRAY['old-hash']);
    INSERT INTO "SystemSettings" ("id", "requireAdminFactor") VALUES (1, false);
    INSERT INTO "Session" VALUES ('legacy-session');
    INSERT INTO "LoginChallenge" VALUES ('legacy-challenge');
  `);
  const migrationSql = await readFile(join(root, 'backend', 'prisma', 'migrations', '20261209100000_email_otp_only', 'migration.sql'), 'utf8');
  await fixture.query(migrationSql);
  const legacyUser = await fixture.query('SELECT "legacyTotpSecret", "legacyTotpRecoveryHashes", "emailVerifiedAt" FROM "User" WHERE "id" = $1', ['legacy-admin']);
  assert.deepEqual(legacyUser.rows[0], { legacyTotpSecret: 'encrypted-legacy-secret', legacyTotpRecoveryHashes: ['old-hash'], emailVerifiedAt: null });
  assert.equal((await fixture.query('SELECT count(*)::int AS count FROM "Session"')).rows[0].count, 0);
  assert.equal((await fixture.query('SELECT count(*)::int AS count FROM "LoginChallenge"')).rows[0].count, 0);
  const policy = await fixture.query('SELECT "requireAdminEmailOtp", "requireEmailOtp" FROM "SystemSettings" WHERE "id" = 1');
  assert.deepEqual(policy.rows[0], { requireAdminEmailOtp: true, requireEmailOtp: false });
  console.log('Legacy account migration fixture passed: TOTP data preserved as inert legacy values, all sessions/challenges revoked, and administrator Email OTP forced on.');
} finally { await fixture.end(); }

  const backendDirectory = join(root, 'backend');
  const cli = join(root, 'node_modules', 'prisma', 'build', 'index.js');
  const env = { ...process.env, NODE_ENV: 'development', VERCEL: '', DATABASE_URL: qaUrl.toString(), DATABASE_URL_UNPOOLED: qaUrl.toString() };
  const migration = spawnSync(process.execPath, [cli, 'migrate', 'deploy', '--config', 'prisma7.config.ts'], {
    cwd: backendDirectory,
    env,
    encoding: 'utf8',
    timeout: 180_000,
  });
  if (migration.status !== 0) throw Error(`Isolated Prisma migration deploy failed with exit ${migration.status ?? 'unknown'}.`);

  const prismaModule = await import('../backend/src/infrastructure/database/prisma.js');
  prisma = prismaModule.prisma;
  pool = prismaModule.pool;
  const actualDatabase = await prisma.$queryRaw`SELECT current_database() AS name`;
  assert.equal(actualDatabase[0]?.name, databaseName, 'Prisma must use the uniquely named QA database.');
  const migrationCount = await prisma.$queryRaw`SELECT count(*)::int AS count FROM "_prisma_migrations" WHERE "finished_at" IS NOT NULL`;
  assert.equal(migrationCount[0]?.count, 31, 'All committed migrations should apply to the isolated database.');

  const constraint = await prisma.$queryRaw`SELECT convalidated FROM pg_constraint WHERE conname = 'Stock_nonnegative_totals'`;
  assert.equal(constraint[0]?.convalidated, false, 'The historical stock constraint should be NOT VALID before explicit isolated validation.');
  await prisma.$executeRawUnsafe('ALTER TABLE "Stock" VALIDATE CONSTRAINT "Stock_nonnegative_totals"');
  const validated = await prisma.$queryRaw`SELECT convalidated FROM pg_constraint WHERE conname = 'Stock_nonnegative_totals'`;
  assert.equal(validated[0]?.convalidated, true, 'The nonnegative stock constraint should validate in the empty isolated database.');

  const { sendEmailOtp } = await import('../backend/src/email-otp.js');
  const provisioning = spawnSync(process.execPath, [
    join(root, 'backend', 'scripts', 'admin-provisioning.mjs'),
    '--provision', `security-${databaseName}@qa.test`, 'Security QA Administrator',
    '--confirm-target', databaseName,
  ], { cwd: root, env: process.env, encoding: 'utf8', timeout: 30_000 });
  assert.equal(provisioning.status, 0, `One-time first-administrator provisioning failed: ${provisioning.stderr}`);
  const provisioned = JSON.parse(provisioning.stdout);
  assert.equal(provisioned.action, 'provisioned');
  assert.ok(provisioned.temporaryPassword.length >= 32);
  const email = provisioned.email;
  let password = provisioned.temporaryPassword;
  const secondProvision = spawnSync(process.execPath, [
    join(root, 'backend', 'scripts', 'admin-provisioning.mjs'),
    '--provision', `other-${databaseName}@qa.test`, 'Second Administrator',
    '--confirm-target', databaseName,
  ], { cwd: root, env: process.env, encoding: 'utf8', timeout: 30_000 });
  assert.notEqual(secondProvision.status, 0, 'A second first-administrator provisioning must be refused.');
  assert.equal((await prisma.systemSettings.findUnique({ where: { id: 1 } })).requireAdminEmailOtp, true);

  const { createApp } = await import('../backend/src/create-app.js');
  const { businessRouter } = await import('../backend/src/business.js');
  smtpServer = new SMTPServer({
    authOptional: true,
    disabledCommands: ['STARTTLS'],
    onAuth(_auth, _session, callback) { callback(null, { user: 'qa' }); },
    onData(stream, _session, callback) {
      let message = '';
      stream.on('data', (chunk) => { message += chunk.toString('utf8'); });
      stream.on('end', () => { smtpMessages.push(message); callback(null, 'Mock message accepted'); });
    },
  });
  await new Promise((resolveListen, rejectListen) => {
    smtpServer.once('error', rejectListen);
    smtpServer.listen(0, '127.0.0.1', resolveListen);
  });
  const smtpPort = smtpServer.server.address().port;
  const qaSmtpEnvironment = {
    ...process.env,
    NODE_ENV: 'test',
    SMTP_ALLOW_INSECURE_TEST: 'true',
    SMTP_HOST: '127.0.0.1',
    SMTP_PORT: String(smtpPort),
    SMTP_SECURE: 'false',
    SMTP_USER: 'qa-user',
    SMTP_PASSWORD: 'qa-password',
    SMTP_FROM: 'M2U & Top-Up <no-reply@example.test>',
  };
  const sendOtp = async (message) => {
    if (deliveryFailure) throw Error('mock mail delivery failure');
    await sendEmailOtp(message, qaSmtpEnvironment);
  };
  const app = createApp(businessRouter({ sendOtp }));
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolveListen, rejectListen) => {
    server.once('listening', resolveListen);
    server.once('error', rejectListen);
  });
  const address = server.address();
  const base = `http://127.0.0.1:${address.port}/api/v1`;
  const request = async (path, body, token) => {
    const response = await fetch(`${base}/${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        connection: 'close',
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        origin: 'https://untrusted.example',
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }).catch((error) => { throw new Error(`Request ${path} failed: ${error.message}`, { cause: error }); });
    return { response, body: await response.json() };
  };

  const health = await fetch(`${base}/health`, { headers: { origin: 'https://untrusted.example' } });
  assert.equal(health.status, 200);
  assert.match(health.headers.get('content-security-policy'), /default-src 'none'/);
  assert.equal(health.headers.get('x-frame-options'), 'DENY');
  assert.equal(health.headers.get('strict-transport-security'), 'max-age=31536000; includeSubDomains');
  assert.equal(health.headers.get('access-control-allow-origin'), null, 'Untrusted CORS origin must not be reflected.');

  const registrationStatus = await request('registration-status');
  assert.equal(registrationStatus.body.enabled, false, 'Production registration must be off without explicit environment opt-in.');
  const registration = await request('register', { name: 'Rejected QA', email: 'rejected@qa.test', phone: '+93700000000', password, confirmPassword: password });
  assert.equal(registration.response.status, 403, 'Production registration must fail closed by default.');

  const user = await prisma.user.findUnique({ where: { email } });
  await prisma.user.update({ where: { id: user.id }, data: {
    legacyTotpSecret: 'retained-encrypted-authenticator-secret',
    legacyTotpRecoveryHashes: ['retained-legacy-recovery-hash'],
  } });
  const cooldownHash = (id) => createHash('sha256').update(`email-otp-cooldown:${id}`).digest('hex');
  const expireCooldown = async () => {
    await prisma.authRateLimit.updateMany({ where: { key: cooldownHash(user.id) }, data: { expiresAt: new Date(Date.now() - 1) } });
    await prisma.loginChallenge.updateMany({ where: { userId: user.id }, data: { sentAt: new Date(Date.now() - 61_000) } });
  };
  const latestOtp = () => {
    const match = smtpMessages.at(-1)?.match(/>(\d{6})<|\r?\n\r?\n(\d{6})\r?\n/);
    assert.ok(match, 'Mock SMTP server should receive the six-digit OTP email.');
    return match[1] ?? match[2];
  };
  assert.equal((await request('finance')).response.status, 401, 'Unauthenticated business API access must be rejected.');
  const blockedLegacy = await request('login', { email, password });
  assert.equal(blockedLegacy.response.status, 403, 'Legacy TOTP account must not silently switch factors.');
  const migrated = spawnSync(process.execPath, [
    join(root, 'backend', 'scripts', 'admin-provisioning.mjs'), '--migrate-legacy', email,
    '--confirm-target', databaseName, '--confirm-identity-and-mailbox',
  ], { cwd: root, env: process.env, encoding: 'utf8', timeout: 30_000 });
  assert.equal(migrated.status, 0, 'Authorized offline legacy migration must succeed.');
  password = JSON.parse(migrated.stdout).temporaryPassword;
  const firstLogin = await request('login', { email, password });
  assert.equal(firstLogin.response.status, 202);
  assert.equal(firstLogin.body.emailOtpRequired, true);
  assert.equal(firstLogin.body.token, undefined, 'A legacy authenticator account receives no session from password-only login.');
  assert.equal(firstLogin.body.maskedEmail, 's***@q***.test');
  assert.equal(Object.hasOwn(firstLogin.body, 'code'), false, 'OTP must never be returned by the API.');
  assert.equal(await prisma.session.count({ where: { userId: user.id } }), 0, 'No authenticated session exists before email OTP verification.');
  const migratedLegacyAccount = await prisma.user.findUnique({ where: { id: user.id } });
  assert.equal(migratedLegacyAccount.legacyTotpSecret, null);
  assert.deepEqual(migratedLegacyAccount.legacyTotpRecoveryHashes, []);
  const firstCode = latestOtp();
  const challengeAudit = await prisma.auditLog.findMany({ where: { actorId: user.id } });
  assert.equal(JSON.stringify(challengeAudit).includes(firstCode), false, 'Audit records must never contain OTP codes.');
  const firstChallengeHash = createHash('sha256').update(firstLogin.body.challenge).digest('hex');
  const storedChallenge = await prisma.loginChallenge.findUnique({ where: { tokenHash: firstChallengeHash } });
  assert.match(storedChallenge.otpHmac, /^v1\.[a-f0-9]{64}\.[a-f0-9]{64}$/);
  assert.notEqual(storedChallenge.otpHmac, firstCode, 'Only a keyed HMAC is stored, never the plaintext OTP.');
  const cooldownBlocked = await request('login/resend-email-otp', { challenge: firstLogin.body.challenge });
  assert.equal(cooldownBlocked.response.status, 429, 'Resend must honor the account cooldown.');
  await expireCooldown();
  const resent = await request('login/resend-email-otp', { challenge: firstLogin.body.challenge });
  assert.equal(resent.response.status, 202);
  assert.notEqual(resent.body.challenge, firstLogin.body.challenge);
  const secondCode = latestOtp();
  assert.notEqual(secondCode, firstCode);
  assert.equal((await request('login/verify-email-otp', { challenge: resent.body.challenge, code: firstCode })).response.status, 401, 'Resend invalidates the previous code.');
  const concurrent = await Promise.all([
    request('login/verify-email-otp', { challenge: resent.body.challenge, code: secondCode }),
    request('login/verify-email-otp', { challenge: resent.body.challenge, code: secondCode }),
  ]);
  assert.ok(concurrent.filter(({ response }) => response.status === 200).length === 1 && concurrent.some(({ response }) => [401, 409].includes(response.status)), 'Concurrent OTP verification must create one session only; the serialization loser is rejected as a conflict.');
  const sessionToken = concurrent.find(({ response }) => response.status === 200).body.token;
  assert.ok(sessionToken);
  assert.equal(concurrent.find(({ response }) => response.status === 200).body.user.emailVerified, true, 'Verified ownership is reflected immediately in the authenticated user response.');
  assert.equal(await prisma.session.count({ where: { userId: user.id } }), 1, 'Concurrent verification creates at most one session.');
  assert.equal((await request('me', undefined, sessionToken)).response.status, 200);
  assert.equal((await request('finance', undefined, sessionToken)).response.status, 200, 'Administrator reaches the dashboard after OTP verification.');
  assert.equal((await request('login/verify-email-otp', { challenge: resent.body.challenge, code: secondCode })).response.status, 401, 'A verified OTP cannot be replayed.');

  const wrongEmailChange = await request('me/email/change', { email: `new-${databaseName}@qa.test`, password: 'wrong-password' }, sessionToken);
  assert.equal(wrongEmailChange.response.status, 403, 'Email changes require password reauthentication.');
  await expireCooldown();
  const emailChange = await request('me/email/change', { email: `new-${databaseName}@qa.test`, password }, sessionToken);
  assert.equal(emailChange.response.status, 202);
  const changeCode = latestOtp();
  assert.equal(emailChange.body.purpose, 'EMAIL_CHANGE_OLD');
  assert.equal((await request('login/verify-email-otp', { challenge: emailChange.body.challenge, code: changeCode })).response.status, 401, 'Email changes require the originating session.');
  const nextEmail = await request('login/verify-email-otp', { challenge: emailChange.body.challenge, code: changeCode }, sessionToken);
  assert.equal(nextEmail.response.status, 202);
  assert.equal(nextEmail.body.purpose, 'EMAIL_CHANGE_NEW');
  assert.equal((await prisma.user.findUnique({ where: { id: user.id } })).email, email);
  const changed = await request('login/verify-email-otp', { challenge: nextEmail.body.challenge, code: latestOtp() }, sessionToken);
  assert.equal(changed.response.status, 200);
  assert.equal(changed.body.emailChanged, true, 'A new address is applied only after its OTP is verified.');
  assert.equal((await request('me', undefined, sessionToken)).response.status, 401, 'Changing email revokes existing sessions.');
  const updatedUser = await prisma.user.findUnique({ where: { id: user.id } });
  assert.equal(updatedUser.email, `new-${databaseName}@qa.test`);
  assert.ok(updatedUser.emailVerifiedAt);

  // Begin a new simulated rate-limit window for the independent delivery
  // failure / brute-force scenarios, without weakening production limits.
  await prisma.authRateLimit.updateMany({ data: { expiresAt: new Date(Date.now() - 1) } });
  deliveryFailure = true;
  await expireCooldown();
  const failedDelivery = await request('login', { email: updatedUser.email, password });
  assert.equal(failedDelivery.response.status, 503, 'Email delivery failure returns a generic service error.');
  assert.equal(await prisma.loginChallenge.count({ where: { userId: user.id, purpose: 'LOGIN' } }), 0, 'Failed delivery removes the unusable challenge.');
  deliveryFailure = false;
  await expireCooldown();
  const existingAdminLogin = await request('login', { email: updatedUser.email, password });
  assert.equal(existingAdminLogin.response.status, 202, 'Existing administrators continue to use email OTP.');
  const expiredCode = latestOtp();
  const expiredHash = createHash('sha256').update(existingAdminLogin.body.challenge).digest('hex');
  await prisma.loginChallenge.update({ where: { tokenHash: expiredHash }, data: { expiresAt: new Date(Date.now() - 1) } });
  assert.equal((await request('login/verify-email-otp', { challenge: existingAdminLogin.body.challenge, code: expiredCode })).response.status, 401, 'Expired OTPs are rejected.');
  await expireCooldown();
  const fiveAttemptLogin = await request('login', { email: updatedUser.email, password });
  assert.equal(fiveAttemptLogin.response.status, 202);
  const verifyRateKey = createHash('sha256').update(`email-otp-verify-user:${user.id}`).digest('hex');
  const fiveAttemptCode = latestOtp();
  const wrongCode = fiveAttemptCode === '999999' ? '000000' : '999999';
  for (let attempt = 0; attempt < 5; attempt += 1)
    assert.equal((await request('login/verify-email-otp', { challenge: fiveAttemptLogin.body.challenge, code: wrongCode })).response.status, 401);
  assert.equal((await request('login/verify-email-otp', { challenge: fiveAttemptLogin.body.challenge, code: fiveAttemptCode })).response.status, 401, 'A challenge is limited to five verification attempts.');
  const verifyRateBeforeNewChallenge = await prisma.authRateLimit.findUnique({ where: { key: verifyRateKey } });
  await expireCooldown();
  const subsequentLogin = await request('login', { email: updatedUser.email, password });
  assert.equal(subsequentLogin.response.status, 202);
  const verifyRateAfterNewLogin = await prisma.authRateLimit.findUnique({ where: { key: verifyRateKey } });
  assert.ok(verifyRateAfterNewLogin.count >= verifyRateBeforeNewChallenge.count, 'New login challenges do not reset account verification rate limits.');
  await prisma.loginChallenge.deleteMany({ where: { tokenHash: createHash('sha256').update(subsequentLogin.body.challenge).digest('hex') } });
  assert.ok(await prisma.auditLog.findFirst({ where: { action: 'EMAIL_OWNERSHIP_VERIFIED', reference: user.id } }));
  await expireCooldown();
  const backupLogin = await request('login', { email: updatedUser.email, password });
  assert.equal(backupLogin.response.status, 202);
  const backupCode = latestOtp();
  const backupVerified = await request('login/verify-email-otp', { challenge: backupLogin.body.challenge, code: backupCode });
  assert.equal(backupVerified.response.status, 200);
  const backupToken = backupVerified.body.token;
  async function databaseSnapshot(client) {
    const tables = (await client.query("SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename")).rows;
    const fingerprints = {};
    for (const { tablename } of tables) {
      const quoted = '"' + tablename.replaceAll('"', '""') + '"';
      const rows = (await client.query(`SELECT to_jsonb(t)::text AS value FROM public.${quoted} t ORDER BY to_jsonb(t)::text`)).rows;
      fingerprints[tablename] = { count: rows.length, digest: createHash('sha256').update(JSON.stringify(rows)).digest('hex') };
    }
    const constraints = (await client.query("SELECT conrelid::regclass::text AS relation, conname, convalidated, pg_get_constraintdef(oid) AS definition FROM pg_constraint WHERE connamespace = 'public'::regnamespace ORDER BY 1,2")).rows;
    const indexes = (await client.query("SELECT tablename,indexname,indexdef FROM pg_indexes WHERE schemaname='public' ORDER BY 1,2")).rows;
    return { fingerprints, constraints, indexes };
  }
  const sourceClient = new Client({ connectionString: qaUrl.toString() });
  await sourceClient.connect();
  let sourceSnapshot;
  try { sourceSnapshot = await databaseSnapshot(sourceClient); } finally { await sourceClient.end(); }
  const backup = await request('backups', {}, backupToken);
  assert.equal(backup.response.status, 201, 'Authorized isolated backup should succeed.');
  assert.match(backup.body.id ?? '', /^[0-9a-f-]{36}$/i, 'Backup should return a UUID identifier.');
  const listedBackups = await request('backups', undefined, backupToken);
  assert.equal(listedBackups.response.status, 200);
  assert.ok(listedBackups.body.backups.some((item) => item.id === backup.body.id), 'New backup must be present in the private backup directory.');
  const download = await fetch(`${base}/backups/${backup.body.id}/download`, { headers: { authorization: `Bearer ${backupToken}` } });
  if (download.status !== 200) throw Error(`Isolated backup download failed: ${download.status}: ${(await download.json()).error}`);
  assert.equal(download.status, 200);
  assert.ok((await download.arrayBuffer()).byteLength > 0);
  const restored = await request(`backups/${backup.body.id}/restore`, {
    confirmation: 'RESTORE TO NEW DATABASE', password,
  }, backupToken);
  assert.equal(restored.response.status, 201, 'Authorized restore to a new isolated database should succeed.');
  restoredName = restored.body.database;
  assert.match(restoredName, /^m2u_restore_[a-f0-9]{20}$/);
  const restoredUrl = new URL(adminUrl);
  restoredUrl.pathname = `/${restoredName}`;
  const restoredClient = new Client({ connectionString: restoredUrl.toString() });
  await restoredClient.connect();
  try {
    assert.equal((await restoredClient.query('SELECT current_database() AS name')).rows[0].name, restoredName);
    assert.equal((await restoredClient.query('SELECT count(*)::int AS count FROM "User"')).rows[0].count, 1);
    assert.deepEqual(await databaseSnapshot(restoredClient), sourceSnapshot, 'Restored schema, indexes, constraints and table fingerprints must match the pre-backup snapshot.');
  } finally { await restoredClient.end(); }
  const tokenHash = createHash('sha256').update(backupToken).digest('hex');
  const session = await prisma.session.findUnique({ where: { tokenHash } });
  assert.ok(session, 'Only a hash of the bearer token should be persisted.');
  assert.notEqual(session.tokenHash, backupToken);
  assert.equal((await request('me', undefined, backupToken)).response.status, 200);
  assert.equal((await request('logout', {}, backupToken)).response.status, 200);
  assert.equal((await request('me', undefined, backupToken)).response.status, 401, 'Logout must revoke the session.');

  await prisma.authRateLimit.updateMany({ data: { expiresAt: new Date(Date.now() - 1) } });
  const recovery = spawnSync(process.execPath, [
    join(root, 'backend', 'scripts', 'admin-provisioning.mjs'), '--recover', updatedUser.email,
    '--confirm-target', databaseName, '--confirm-identity-and-mailbox',
  ], { cwd: root, env: process.env, encoding: 'utf8', timeout: 30_000 });
  assert.equal(recovery.status, 0, `Offline administrator recovery failed: ${recovery.stderr}`);
  const recovered = JSON.parse(recovery.stdout);
  assert.equal(recovered.action, 'recovery-started');
  assert.equal(await prisma.session.count({ where: { userId: recovered.userId } }), 0, 'Recovery must revoke all previous sessions.');
  await expireCooldown();
  const recoveryLogin = await request('login', { email: updatedUser.email, password: recovered.temporaryPassword });
  assert.equal(recoveryLogin.response.status, 202);
  const recoveredCode = latestOtp();
  assert.equal((await request('finance', undefined, recoveryLogin.body.token)).response.status, 401, 'Recovery never issues a pre-OTP session.');
  const recoveryVerified = await request('login/verify-email-otp', { challenge: recoveryLogin.body.challenge, code: recoveredCode });
  assert.equal(recoveryVerified.response.status, 200, 'Recovery requires mailbox ownership and succeeds only after Email OTP.');
  assert.equal((await request('finance', undefined, recoveryVerified.body.token)).response.status, 200);
  assert.ok(await prisma.auditLog.findFirst({ where: { action: 'ADMIN_EMAIL_OTP_RECOVERY_STARTED', reference: recovered.userId } }));

  console.log(`Email OTP QA passed on a fresh isolated database: ${migrationCount[0].count} migrations, one-time first-admin provisioning, mock SMTP delivery, email ownership verification, keyed HMAC storage, no pre-auth sessions, resend cooldown and invalidation, 5-attempt and persistent rate limits, expiry, concurrency/replay rejection, verified email change with session revocation, secure recovery, existing admin login, and isolated backup/restore regression. Database: ${databaseName}.`);
} finally {
  await cleanupQaDatabase();
  assert.equal(databaseDropped, true, 'Isolated QA database must be removed after verification.');
}
