import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const maintenance = process.env.QA_MAINTENANCE_URL;
if (!maintenance) throw Error('QA_MAINTENANCE_URL is required');
const adminUrl = new URL(maintenance);
if (!['postgres:', 'postgresql:'].includes(adminUrl.protocol) || adminUrl.hostname !== '127.0.0.1' ||
    !adminUrl.port || adminUrl.pathname !== '/postgres' || adminUrl.search || adminUrl.hash)
  throw Error('Only an explicit loopback /postgres maintenance target is allowed');
const name = `m2u_auth_session_qa_${randomUUID().replaceAll('-', '').slice(0, 12)}`;
const qaUrl = new URL(adminUrl);
qaUrl.pathname = `/${name}`;
const admin = new pg.Client({ connectionString: adminUrl.toString() });
await admin.connect();
assert.equal((await admin.query('SELECT current_database() AS name')).rows[0].name, 'postgres');
assert.equal((await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [name])).rowCount, 0);
await admin.query(`CREATE DATABASE "${name}"`);
let server;
let prisma;
let pool;
const results = [];
try {
  process.env.DATABASE_URL = qaUrl.toString();
  process.env.DATABASE_URL_UNPOOLED = qaUrl.toString();
  process.env.NODE_ENV = 'test';
  process.env.EMAIL_OTP_HMAC_KEY = randomBytes(32).toString('hex');
  delete process.env.VERCEL;
  delete process.env.DEMO_MODE;
  const cli = join(root, 'node_modules', 'prisma', 'build', 'index.js');
  const migration = spawnSync(process.execPath, [cli, 'migrate', 'deploy', '--config', 'prisma7.config.ts'], {
    cwd: join(root, 'backend'),
    env: { ...process.env, NODE_ENV: 'development' }, encoding: 'utf8', timeout: 180_000,
  });
  assert.equal(migration.status, 0, `Disposable migration failed: ${migration.stderr}`);
  ({ prisma, pool } = await import('../backend/src/infrastructure/database/prisma.js'));
  assert.equal((await prisma.$queryRaw`SELECT current_database() AS name`)[0].name, name);
  const { passwordHash, businessRouter } = await import('../backend/src/business.js');
  const { createApp } = await import('../backend/src/create-app.js');
  const adminPassword = `Admin-${randomBytes(20).toString('hex')}!`;
  const userPassword = `User-${randomBytes(20).toString('hex')}!`;
  const newPassword = `New-${randomBytes(20).toString('hex')}!`;
  const administrator = await prisma.user.create({ data: {
    name: 'QA Administrator', email: `admin-${name}@qa.test`, passwordHash: passwordHash(adminPassword),
    role: 'ADMIN', emailVerifiedAt: new Date(), active: true, registrationStatus: 'APPROVED',
  } });
  const user = await prisma.user.create({ data: {
    name: 'QA Sales User', email: `user-${name}@qa.test`, passwordHash: passwordHash(userPassword),
    role: 'SALES', emailVerifiedAt: new Date(), active: true, registrationStatus: 'APPROVED',
  } });
  let code;
  server = createApp(businessRouter({ sendOtp: async (message) => { code = message.code; } })).listen(0, '127.0.0.1');
  await new Promise((resolveListen, rejectListen) => { server.once('listening', resolveListen); server.once('error', rejectListen); });
  const base = `http://127.0.0.1:${server.address().port}/api/v1`;
  async function request(path, body, token) {
    const response = await fetch(`${base}/${path}`, {
      method: body === undefined ? 'GET' : path.startsWith('users/') ? 'PUT' : 'POST',
      headers: { connection: 'close', ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        ...(token ? { authorization: `Bearer ${token}` } : {}) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: response.status, body: await response.json() };
  }
  async function login(email, password) {
    const attempt = await request('login', { email, password });
    if (attempt.status === 202) {
      assert.ok(code, 'Mock sender should receive Email OTP');
      const verified = await request('login/verify-email-otp', { challenge: attempt.body.challenge, code });
      assert.equal(verified.status, 200);
      return verified.body.token;
    }
    assert.equal(attempt.status, 200);
    return attempt.body.token;
  }
  const adminToken = await login(administrator.email, adminPassword);
  const fixed = randomBytes(32).toString('hex');
  assert.equal((await request('me', undefined, fixed)).status, 401);
  const [a, b] = await Promise.all([
    login(user.email, userPassword),
    login(user.email, userPassword),
  ]);
  assert.notEqual(a, b);
  assert.notEqual(a, fixed);
  assert.equal((await request('me', undefined, a)).status, 200);
  assert.equal((await request('me', undefined, b)).status, 200);
  results.push(['session fixation prevention', '401 forged token; distinct valid token', '401 forged token; distinct valid token']);
  results.push(['concurrent sessions', 'two distinct tokens, both 200', 'two distinct tokens, both 200']);
  assert.equal((await request('logout', {}, a)).status, 200);
  assert.equal((await request('me', undefined, a)).status, 401);
  assert.equal((await request('me', undefined, b)).status, 200);
  results.push(['logout revocation', '200 logout, then 401; other session 200', '200 logout, then 401; other session 200']);
  await prisma.session.update({ where: { tokenHash: createHash('sha256').update(b).digest('hex') }, data: { expiresAt: new Date(Date.now() - 1000) } });
  assert.equal((await request('me', undefined, b)).status, 401);
  results.push(['session expiration', '401 after stored expiry', '401 after stored expiry']);
  const c = await login(user.email, userPassword);
  const d = await login(user.email, userPassword);
  assert.equal((await request('me/password', { currentPassword: userPassword, password: newPassword }, c)).status, 200);
  assert.equal((await request('me', undefined, c)).status, 401);
  assert.equal((await request('me', undefined, d)).status, 401);
  assert.equal((await request('login', { email: user.email, password: userPassword })).status, 401);
  results.push(['password-change revocation', '200 change; both old tokens 401; old password 401', '200 change; both old tokens 401; old password 401']);
  const e = await login(user.email, newPassword);
  const changed = await request(`users/${user.id}`, { permissions: [] }, adminToken);
  assert.equal(changed.status, 200);
  assert.equal((await request('me', undefined, e)).status, 401);
  results.push(['permission-change invalidation', '200 update; old token 401', '200 update; old token 401']);
  const f = await login(user.email, newPassword);
  assert.equal((await request(`users/${user.id}`, { active: false }, adminToken)).status, 200);
  assert.equal((await request('me', undefined, f)).status, 401);
  results.push(['disabled-user revocation', '200 disable; old token 401', '200 disable; old token 401']);
  for (const token of [a, b, c, d, e, f]) assert.equal((await request('me', undefined, token)).status, 401);
  results.push(['revoked-token access', 'all six tokens 401', 'all six tokens 401']);
  for (const [test, expected, received] of results) console.log(`PASS ${test}: expected ${expected}; received ${received}`);
} finally {
  if (server) { server.closeAllConnections(); await new Promise((done) => server.close(done)); }
  if (prisma) await prisma.$disconnect();
  if (pool) await pool.end();
  assert.equal((await admin.query('SELECT current_database() AS name')).rows[0].name, 'postgres');
  const active = await admin.query('SELECT count(*)::int AS count FROM pg_stat_activity WHERE datname = $1', [name]);
  assert.equal(active.rows[0].count, 0, 'Refusing to drop a database with active connections');
  await admin.query(`DROP DATABASE "${name}"`);
  await admin.end();
}
