import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { createRequire } from 'node:module';
import { fileURLToPath, URL } from 'node:url';
import dotenv from 'dotenv';
import process from 'node:process';
import console from 'node:console';

dotenv.config({ path: fileURLToPath(new URL('../.env', import.meta.url)) });
const fetch = globalThis.fetch;
const source = new URL(process.env.DATABASE_URL ?? '');
if (!['localhost', '127.0.0.1', '::1'].includes(source.hostname)) throw Error('QA only permits an isolated database on local PostgreSQL; Neon and remote hosts are refused.');
const root = fileURLToPath(new URL('../', import.meta.url));
const { Client } = createRequire(import.meta.url)('pg');
const name = `m2u_notification_qa_${randomUUID().slice(0, 8)}`;
const maintenanceUrl = new URL(source); maintenanceUrl.pathname = '/postgres';
const qaUrl = new URL(source); qaUrl.pathname = `/${name}`;
const email = `notice-${randomUUID().slice(0, 8)}@notification-qa.test`;
const password = `${randomBytes(22).toString('hex')}Qa!`;
const env = { ...process.env, DATABASE_URL: qaUrl.toString(), ADMIN_EMAIL: email, ADMIN_PASSWORD: password, PORT: '4016', TOTP_ENCRYPTION_KEY: randomBytes(32).toString('hex') };
const run = (command, args) => {
  const result = spawnSync(command, args, { cwd: root, env, stdio: 'inherit' });
  if (result.status !== 0) throw new Error(`${command} failed: ${result.status}`);
};
let api; let db; const maintenance = new Client({ connectionString: maintenanceUrl.toString() });
try {
  await maintenance.connect();
  await maintenance.query(`CREATE DATABASE "${name}"`);
  await maintenance.end();
  run('cmd.exe', ['/d', '/s', '/c', 'npm.cmd exec --workspace backend -- prisma migrate deploy --config prisma7.config.ts']);
  run(process.execPath, ['backend/scripts/seed.js']);
  api = spawn(process.execPath, ['backend/src/server.js'], { cwd: root, env, stdio: 'ignore' });
  const base = 'http://127.0.0.1:4016/api/v1';
  let ready = false;
  for (let attempt = 0; attempt < 100; attempt++) {
    try { if ((await fetch(`${base}/health`)).ok) { ready = true; break; } } catch { /* API is starting. */ }
    if (api.exitCode !== null) throw Error('Isolated notification API exited during startup');
    await delay(100);
  }
  assert.equal(ready, true);
  db = new Client({ connectionString: qaUrl.toString() }); await db.connect();
  const admin = await (await fetch(`${base}/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }) })).json();
  assert.ok(admin.token);
  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${admin.token}` };
  const request = async (method, path, body, expected = 200) => {
    const response = await fetch(`${base}/${path}`, { method, headers, ...(body ? { body: JSON.stringify(body) } : {}) });
    const data = await response.json();
    assert.equal(response.status, expected, `${method} ${path}: ${JSON.stringify(data)}`);
    return data;
  };
  const adminId = (await db.query('SELECT id FROM "User" WHERE email=$1', [email])).rows[0].id;
  const secondBranch = randomUUID(), requester = randomUUID(), network = randomUUID(), sim = randomUUID(), stock = randomUUID(), customer = randomUUID(), supplier = randomUUID();
  const tag = randomUUID().slice(0, 8);
  await db.query('INSERT INTO "Branch" (id,name,code,province,"createdAt","updatedAt") VALUES ($1,$2,$3,$4,now(),now())', [secondBranch, 'Other QA branch', `NQ-${tag}`, 'QA']);
  await db.query('INSERT INTO "Network" (id,name,code,"lowStock","createdAt","updatedAt") VALUES ($1,$2,$3,10,now(),now())', [network, 'QA network', `NN-${tag}`]);
  await db.query('INSERT INTO "Sim" (id,number,"networkId","createdAt","updatedAt") VALUES ($1,$2,$3,now(),now())', [sim, `SIM-${tag}`, network]);
  await db.query('INSERT INTO "Stock" (id,code,"simId","branchId",available,reserved,value,active,"createdAt","updatedAt") VALUES ($1,$2,$3,$4,2,0,0,true,now(),now())', [stock, `ST-${tag}`, sim, secondBranch]);
  await db.query('INSERT INTO "Customer" (id,name,"branchId","createdAt","updatedAt") VALUES ($1,$2,$3,now(),now())', [customer, 'QA Customer', secondBranch]);
  await db.query('INSERT INTO "Supplier" (id,name,"createdAt","updatedAt") VALUES ($1,$2,now(),now())', [supplier, 'QA Supplier']);
  await db.query('INSERT INTO "User" (id,name,email,"passwordHash",role,active,"registrationStatus",permissions,"permissionsConfigured","createdAt","updatedAt") VALUES ($1,$2,$3,$4,$5,true,$6,$7,false,now(),now())', [requester, 'QA requester', `requester-${tag}@qa.test`, 'not-used', 'SALES', 'APPROVED', []]);
  const hqBranch = (await db.query('SELECT id FROM "Branch" WHERE code=$1', ['HQ'])).rows[0].id;
  const hqStock = randomUUID(), hqCustomer = randomUUID(), hqNetwork = randomUUID(), hqSim = randomUUID();
  await db.query('INSERT INTO "Network" (id,name,code,"lowStock","createdAt","updatedAt") VALUES ($1,$2,$3,0,now(),now())', [hqNetwork, 'Other QA network', `HN-${tag}`]);
  await db.query('INSERT INTO "Sim" (id,number,"networkId","createdAt","updatedAt") VALUES ($1,$2,$3,now(),now())', [hqSim, `HQ-SIM-${tag}`, hqNetwork]);
  await db.query('INSERT INTO "Stock" (id,code,"simId","branchId",available,reserved,value,active,"createdAt","updatedAt") VALUES ($1,$2,$3,$4,100,0,0,true,now(),now())', [hqStock, `HQ-ST-${tag}`, hqSim, hqBranch]);
  await db.query('INSERT INTO "Customer" (id,name,"branchId","createdAt","updatedAt") VALUES ($1,$2,$3,now(),now())', [hqCustomer, 'Other Branch Customer', hqBranch]);
  const saleFailed = randomUUID(), saleOtherBranch = randomUUID(), saleOpen = randomUUID(), purchaseOpen = randomUUID(), approval = randomUUID();
  await db.query('INSERT INTO "Sale" (id,reference,"customerId","stockId",destination,kind,amount,price,paid,status,"actorId","createdAt","updatedAt") VALUES ($1,$2,$3,$4,$5,$6,1,1000,0,$7,$8,now(),now()),($9,$10,$3,$4,$5,$6,1,2000,0,$11,$8,now(),now())', [saleFailed, `FAIL-${tag}`, customer, stock, '0700000000', 'AIRTIME', 'FAILED', adminId, saleOpen, `AR-${tag}`, 'SUCCESS']);
  await db.query('INSERT INTO "Sale" (id,reference,"customerId","stockId",destination,kind,amount,price,paid,status,"actorId","createdAt","updatedAt") VALUES ($1,$2,$3,$4,$5,$6,1,1000,0,$7,$8,now(),now())', [saleOtherBranch, `OTHER-${tag}`, hqCustomer, hqStock, '0700000001', 'AIRTIME', 'FAILED', adminId]);
  await db.query('INSERT INTO "Purchase" (id,reference,"supplierId","stockId",amount,cost,paid,"actorId","createdAt","updatedAt") VALUES ($1,$2,$3,$4,1,1500,0,$5,now(),now())', [purchaseOpen, `AP-${tag}`, supplier, stock, adminId]);
  await db.query('INSERT INTO "ApprovalRequest" (id,kind,reference,payload,amount,currency,status,"approverRoles","requesterId","createdAt") VALUES ($1,$2,$3,$4::jsonb,1000,$5,$6,$7,$8,now())', [approval, 'QA_REVIEW', `APP-${tag}`, JSON.stringify({}), 'AFN', 'PENDING', ['ADMIN'], requester]);

  const preferences = await request('GET', 'notification-preferences');
  assert.equal(preferences.inApp, true);
  assert.equal(preferences.paymentReminder, false);
  const events = await request('GET', 'notifications');
  const kinds = events.rows.map((row) => row.type);
  for (const kind of ['lowStock', 'pendingApproval', 'failedTransaction', 'receivableReminder', 'payableReminder']) assert.ok(kinds.includes(kind), `Missing ${kind} event: ${JSON.stringify({ events, network: (await db.query('SELECT id,"lowStock",active FROM "Network" WHERE id=$1', [network])).rows, stock: (await db.query('SELECT s.id,s.available,s.active,sim.active AS sim_active,n.active AS network_active FROM "Stock" s JOIN "Sim" sim ON sim.id=s."simId" JOIN "Network" n ON n.id=sim."networkId" WHERE s.id=$1', [stock])).rows })}`);
  assert.equal(new Set(events.rows.map((row) => row.id)).size, events.rows.length, 'Notification IDs are unique');
  assert.ok(events.rows.some((row) => row.id === `failedTransaction:${saleFailed}`));
  await request('GET', 'notifications');
  assert.equal((await db.query('SELECT count(*)::int AS n FROM "AuditLog" WHERE action=$1', ['UPDATE_NOTIFICATION_PREFERENCES'])).rows[0].n, 0, 'Reading events does not write duplicate notifications/audits');
  const saved = await request('PUT', 'notification-preferences', { failedTransaction: false, lowStock: false });
  assert.equal(saved.failedTransaction, false);
  assert.equal(saved.lowStock, false);
  const filtered = await request('GET', 'notifications');
  assert.ok(!filtered.rows.some((row) => ['failedTransaction', 'lowStock'].includes(row.type)));
  await request('PUT', 'notification-preferences', { inApp: false });
  assert.deepEqual(await request('GET', 'notifications'), { rows: [], total: 0 });
  await request('PUT', 'notification-preferences', { paymentReminder: true }, 400);
  await request('PUT', 'notification-preferences', { unknown: true }, 400);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM "AuditLog" WHERE action=$1', ['UPDATE_NOTIFICATION_PREFERENCES'])).rows[0].n, 2);

  // A branch-assigned account only sees its branch's scoped records.
  const branchEmail = `branch-${tag}@qa.test`, branchPassword = `${tag}Branch!123`;
  await request('POST', 'users', { name: 'Branch QA', email: branchEmail, password: branchPassword, role: 'BRANCH_MANAGER', branchId: secondBranch }, 201);
  const branchLogin = await (await fetch(`${base}/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: branchEmail, password: branchPassword }) })).json();
  assert.ok(branchLogin.token);
  const branchEvents = await (await fetch(`${base}/notifications`, { headers: { Authorization: `Bearer ${branchLogin.token}` } })).json();
  assert.ok(branchEvents.rows.some((row) => row.id === `failedTransaction:${saleFailed}`));
  assert.ok(!branchEvents.rows.some((row) => row.id === `failedTransaction:${saleOtherBranch}`), 'Other branch failed sale must not leak');
  assert.ok(branchEvents.rows.some((row) => row.id === `lowStock:${network}`));
  console.log(`Notification QA passed on isolated local ${name}: persisted preferences, validation/audit, real low-stock/pending/failed/unpaid events, stable unique IDs, filtering, and in-app opt-out.`);
} finally {
  if (api && api.exitCode === null) api.kill();
  if (db) await db.end().catch(() => {});
  if (maintenance._connected) await maintenance.end().catch(() => {});
  const drop = new Client({ connectionString: maintenanceUrl.toString() });
  try { await drop.connect(); await drop.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`); } finally { await drop.end().catch(() => {}); }
}
