import { qaLogin } from './qa-email-otp.mjs';
import { qaFetch, assertQaDatabaseEnvironment } from './qa-loopback-http.mjs';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { createRequire } from 'node:module';
import { fileURLToPath, URL } from 'node:url';
import { join } from 'node:path';
import { readdirSync } from 'node:fs';



import dotenv from 'dotenv';
import process from 'node:process';
import console from 'node:console';

dotenv.config({ path: fileURLToPath(new URL('../.env', import.meta.url)) });
assertQaDatabaseEnvironment(process.env);
const root = fileURLToPath(new URL('../', import.meta.url));
const { Client } = createRequire(import.meta.url)('pg');
const source = new URL(process.env.DATABASE_URL);
const name = `m2u_period_qa_${randomUUID().slice(0, 8)}`;
const maintenanceUrl = new URL(source); maintenanceUrl.pathname = '/postgres';
const qaUrl = new URL(source); qaUrl.pathname = `/${name}`;
const email = `admin-${randomUUID().slice(0, 8)}@stock-qa.test`;
const password = `${randomBytes(22).toString('hex')}Qa!`;
const env = { ...process.env, DATABASE_URL: qaUrl.toString(), DATABASE_URL_UNPOOLED: qaUrl.toString(), ADMIN_EMAIL: email, ADMIN_PASSWORD: password, PORT: '4014', FRONTEND_ORIGIN: 'http://127.0.0.1:5181', EMAIL_OTP_HMAC_KEY: randomBytes(32).toString('hex') };
const run = (command, args) => {
  const result = spawnSync(command, args, { cwd: root, env, stdio: 'inherit' });
  if (result.status !== 0) throw new Error(`${command} failed: ${result.status}`);
};
let api; let vite; let browser; let db; const maintenance = new Client({ connectionString: maintenanceUrl.toString() });
try {
  await maintenance.connect();
  await maintenance.query(`CREATE DATABASE "${name}"`);
  await maintenance.end();
  run('cmd.exe', ['/d', '/s', '/c', 'npm.cmd exec --workspace backend -- prisma migrate deploy --config prisma7.config.ts']);
  run(process.execPath, ['backend/scripts/seed.js']);
  api = spawn(process.execPath, ['backend/src/server.js'], { cwd: root, env, stdio: 'ignore' });
  const base = 'http://127.0.0.1:4014/api/v1';
  let ready = false;
  for (let attempt = 0; attempt < 100; attempt++) {
    try { if ((await qaFetch(`${base}/health`)).ok) { ready = true; break; } } catch { /* API is starting */ }
    if (api.exitCode !== null) throw Error('Isolated API exited during startup');
    await delay(100);
  }
  assert.equal(ready, true);
  db = new Client({ connectionString: qaUrl.toString() }); await db.connect();
  const migration = await db.query('SELECT count(*)::int AS count FROM "_prisma_migrations" WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL');
  const migrationCount = readdirSync(join(root, 'backend/prisma/migrations'), { withFileTypes: true }).filter((entry) => entry.isDirectory()).length;
  assert.equal(migration.rows[0].count, migrationCount);
  const request = async (method, path, body, token, expected = 200) => {
    const response = await qaFetch(`${base}/${path}`, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
    const data = await response.json();
    assert.equal(response.status, expected, `${method} ${path}: ${JSON.stringify(data)}`);
    return data;
  };
  const admin = (await qaLogin(base, email, password)).token;

  const secondPassword = `${randomBytes(16).toString('hex')}Qa!`;
  const second = await request('POST', 'users', { name: 'Independent closer', email: `second-${randomUUID()}@period.test`, password: secondPassword, role: 'ADMIN' }, admin, 201);
  const independent = (await qaLogin(base, second.email, secondPassword)).token;
  const bounds = { startsAt: '2001-01-01', endsAt: '2001-02-01', reason: 'Synthetic period plan' };
  const plan = await request('POST', 'periods', bounds, admin, 201);
  await request('POST', 'periods', bounds, admin, 409);
  await request('POST', 'periods/close', bounds, independent, 409);
  await request('POST', `periods/${plan.id}/request-close`, { reason: 'Ready for independent close' }, admin);
  await request('POST', 'periods/close', bounds, admin, 403);
  await request('POST', 'periods/close', { ...bounds, endsAt: '2001-02-02' }, independent, 409);
  // A historical pending approval must block closing without changing records.
  const pendingId = randomUUID();
  await db.query('INSERT INTO "ApprovalRequest" (id,kind,reference,payload,amount,currency,status,"approverRoles","requesterId","createdAt") VALUES ($1,$2,$3,$4,100,$5,$6,$7,$8,$9)', [pendingId, 'FINANCE', randomUUID(), '{}', 'AFN', 'PENDING', ['ADMIN'], second.id, new Date('2001-01-02T00:00:00Z')]);
  await request('POST', 'periods/close', bounds, independent, 409);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM "AccountingPeriod"')).rows[0].n, 0);
  await db.query('UPDATE "ApprovalRequest" SET status=$1 WHERE id=$2', ['CANCELLED', pendingId]);
  const closeResults = await Promise.all([independent, independent].map(async (token) => {
    const response = await qaFetch(`${base}/periods/close`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify(bounds) });
    return { status: response.status, body: await response.json() };
  }));
  assert.deepEqual(closeResults.map((result) => result.status).sort(), [201, 409]);
  const closed = closeResults.find((result) => result.status === 201).body;
  assert.equal(closed.snapshot.version, 2);
  assert.equal(closed.snapshot.inventoryValue, '0');
  assert.equal((await db.query('SELECT "closedPeriodId" FROM "AccountingPeriodPlan" WHERE id=$1', [plan.id])).rows[0].closedPeriodId, closed.id);
  await request('POST', `periods/${closed.id}/correct`, { reason: 'Unsupported reopen' }, admin, 409);
  await assert.rejects(db.query('UPDATE "AccountingPeriod" SET reason=$1 WHERE id=$2', ['Rewrite', closed.id]));
  await assert.rejects(db.query('DELETE FROM "AccountingPeriod" WHERE id=$1', [closed.id]));
  await assert.rejects(db.query('INSERT INTO "Journal" (id,reference,kind,currency,"actorId","createdAt") VALUES ($1,$2,$3,$4,$5,$6)', [randomUUID(), randomUUID(), 'EXPENSE', 'AFN', second.id, new Date('2001-01-03T00:00:00Z')]));
  const unchanged = await request('GET', 'periods', null, independent);
  assert.deepEqual(unchanged.rows[0].snapshot, closed.snapshot);
  const audits = await db.query('SELECT action FROM "AuditLog" WHERE reference=$1 OR reference=$2', [plan.id, closed.id]);
  assert.equal(audits.rows.length, 3);
  // Posting versus close: the database must either include a balanced posting
  // in the snapshot or reject the losing serializable transaction.
  const raceBounds = { startsAt: '2002-01-01', endsAt: '2002-02-01', reason: 'Concurrent posting close' };
  const writer = new Client({ connectionString: qaUrl.toString() });
  await writer.connect();
  await writer.query('BEGIN ISOLATION LEVEL SERIALIZABLE');
  const journalId = randomUUID();
  await writer.query('INSERT INTO "Journal" (id,reference,kind,currency,"actorId","createdAt") VALUES ($1,$2,$3,$4,$5,$6)', [journalId, randomUUID(), 'CAPITAL', 'AFN', second.id, new Date('2002-01-03T00:00:00Z')]);
  for (const [account, debit, credit] of [['CASH', 100, 0], ['CAPITAL', 0, 100]]) await writer.query('INSERT INTO "JournalLine" (id,"journalId",account,debit,credit) VALUES ($1,$2,$3,$4,$5)', [randomUUID(), journalId, account, debit, credit]);
  const racingClose = qaFetch(`${base}/periods/close`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${independent}` }, body: JSON.stringify(raceBounds) });
  await writer.query('COMMIT'); await writer.end();
  const raceResponse = await racingClose;
  const raceBody = await raceResponse.json();
  assert.ok([201, 409].includes(raceResponse.status), JSON.stringify(raceBody));
  if (raceResponse.status === 201) assert.equal(raceBody.snapshot.journalCount, 1);
  else await request('POST', 'periods/close', raceBounds, independent, 201);
  const unbalancedId = randomUUID();
  await db.query('INSERT INTO "Journal" (id,reference,kind,currency,"actorId","createdAt") VALUES ($1,$2,$3,$4,$5,$6)', [unbalancedId, randomUUID(), 'CAPITAL', 'AFN', second.id, new Date('2003-01-03T00:00:00Z')]);
  await request('POST', 'periods/close', { startsAt: '2003-01-01', endsAt: '2003-02-01', reason: 'Must reject missing journal lines' }, independent, 409);
  const branchId = randomUUID(), networkId = randomUUID(), simId = randomUUID(), stockId = randomUUID();
  await db.query('INSERT INTO "Branch" (id,name,code,"updatedAt") VALUES ($1,$2,$3,NOW())', [branchId, 'QA branch', randomUUID()]);
  await db.query('INSERT INTO "Network" (id,name,code,"updatedAt") VALUES ($1,$2,$3,NOW())', [networkId, 'QA network', randomUUID()]);
  await db.query('INSERT INTO "Sim" (id,number,"networkId","updatedAt") VALUES ($1,$2,$3,NOW())', [simId, randomUUID(), networkId]);
  await db.query('INSERT INTO "Stock" (id,code,"simId","branchId",available,value,"updatedAt") VALUES ($1,$2,$3,$4,100,100,NOW())', [stockId, randomUUID(), simId, branchId]);
  await request('POST', 'periods/close', { startsAt: '2004-01-01', endsAt: '2004-02-01', reason: 'Must reject unreconciled inventory' }, independent, 409);
  console.log(`Period closing QA passed on ${name}: ${migrationCount} migrations, create/request, independent authorization, pending approval gate, duplicate/concurrent close, posting race, balanced snapshot, immutable history, backdate and unsupported correction protection.`);
} finally {
  if (api && api.exitCode === null) api.kill();
  if (vite && vite.exitCode === null) vite.kill();
  if (browser) await browser.close().catch(() => {});
  if (db) await db.end().catch(() => {});
  if (maintenance._connected) await maintenance.end().catch(() => {});
  const drop = new Client({ connectionString: maintenanceUrl.toString() });
  try { await drop.connect(); await drop.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`); } finally { await drop.end().catch(() => {}); }
}
