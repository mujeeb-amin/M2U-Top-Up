import { randomBytes, randomUUID } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { createServer as createTcpServer } from 'node:net';
import { setTimeout as sleep } from 'node:timers/promises';
import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath, URL } from 'node:url';
import process from 'node:process';
import console from 'node:console';
import assert from 'node:assert/strict';
import dotenv from 'dotenv';
import { chromium } from 'playwright';
import { decodeBase32, totpCode } from '../backend/src/totp.js';
import { balance } from '../backend/src/finance.js';
import sharp from 'sharp';

dotenv.config({ path: fileURLToPath(new URL('../.env', import.meta.url)) });
const root = fileURLToPath(new URL('../', import.meta.url));
const require = createRequire(import.meta.url);
const { Client } = require('pg');
const qaName = `m2u_qa_codex_${randomUUID().slice(0, 8)}`;
const adminUrl = new URL(process.env.DATABASE_URL);
adminUrl.pathname = '/postgres';
const pg = new Client({ connectionString: adminUrl.toString() });
await pg.connect();
if (
  !(await pg.query('select 1 from pg_database where datname=$1', [qaName]))
    .rowCount
)
  await pg.query(`CREATE DATABASE "${qaName}"`);
await pg.end();
const qaUrl = new URL(process.env.DATABASE_URL);
qaUrl.pathname = `/${qaName}`;
const reservedPorts = new Set();
async function freePort() {
  for (;;) {
    const server = createTcpServer();
    const port = await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', () => resolve(server.address().port));
    });
    await new Promise((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
    if (!reservedPorts.has(port)) {
      reservedPorts.add(port);
      return port;
    }
  }
}
const apiPort = await freePort();
const webPort = await freePort();
const apiBase = `http://127.0.0.1:${apiPort}/api/v1`;
const webBase = `http://127.0.0.1:${webPort}`;
const qaPassword = `${randomBytes(20).toString('hex')}Q!`;
const qaEmail = `admin-${randomUUID().slice(0, 8)}@qa.afghanpower.test`;
process.env.DATABASE_URL = qaUrl.toString();
const qaEnv = {
  ...process.env,
  DATABASE_URL: qaUrl.toString(),
  ADMIN_EMAIL: qaEmail,
  ADMIN_PASSWORD: qaPassword,
  PORT: String(apiPort),
  FRONTEND_ORIGIN: webBase,
  VITE_API_BASE_URL: apiBase,
  TOTP_ENCRYPTION_KEY: randomBytes(32).toString('hex'),
};
function run(command, args, env = qaEnv) {
  const result = spawnSync(command, args, { cwd: root, env, stdio: 'inherit' });
  if (result.status !== 0)
    throw Error(
      `${command} failed (${result.status ?? result.error?.message})`,
    );
}
run('cmd.exe', [
  '/d',
  '/s',
  '/c',
  'npm.cmd exec --workspace backend -- prisma migrate deploy --config prisma7.config.ts',
]);
run(process.execPath, ['--test', 'backend/scripts/finance.test.js']);
run(process.execPath, ['--test', 'backend/scripts/totp.test.js']);
run(process.execPath, ['--test', 'backend/scripts/commission.test.js']);
run('cmd.exe', [
  '/d',
  '/s',
  '/c',
  'npm.cmd run db:generate --workspace backend',
]);
run('cmd.exe', [
  '/d',
  '/s',
  '/c',
  'npm.cmd exec --workspace backend -- prisma validate --config prisma7.config.ts',
]);
// Build the exact frontend served during browser QA, pointed only at the isolated QA API.
run('cmd.exe', ['/d', '/s', '/c', 'npm.cmd run build'], qaEnv);
const { passwordHash } = await import('../backend/src/business.js');
const { prisma } =
  await import('../backend/src/infrastructure/database/prisma.js');
await prisma.user.upsert({
  where: { email: qaEmail },
  update: {
    passwordHash: passwordHash(qaPassword),
    active: true,
    role: 'ADMIN',
  },
  create: {
    email: qaEmail,
    name: 'QA Administrator',
    passwordHash: passwordHash(qaPassword),
    role: 'ADMIN',
  },
});
for (const name of ['AWCC', 'Roshan', 'Etisalat', 'Atoma', 'Salaam'])
  await prisma.network.upsert({
    where: { code: name.toUpperCase() },
    update: {},
    create: { name, code: name.toUpperCase() },
  });
await prisma.branch.upsert({
  where: { code: 'HQ' },
  update: {},
  create: { name: 'QA Headquarters', code: 'HQ' },
});
await prisma.$disconnect();
let api = spawn(process.execPath, ['backend/src/server.js'], {
  cwd: root,
  env: qaEnv,
  stdio: 'ignore',
});
const web = spawn(
  process.execPath,
  [
    '../node_modules/vite/bin/vite.js',
    'preview',
    '--host',
    '127.0.0.1',
    '--port',
    String(webPort),
  ],
  {
    cwd: fileURLToPath(new URL('../frontend/', import.meta.url)),
    env: qaEnv,
    stdio: 'ignore',
  },
);
const stop = () => {
  if (api && api.exitCode === null) api.kill();
  web.kill();
};
try {
  let ready = false;
  for (let i = 0; i < 80; i++) {
    try {
      const h = await globalThis.fetch(`${apiBase}/health`);
      if (h.ok) {
        ready = true;
        break;
      }
    } catch {
      /* retry service startup */
    }
    if (api.exitCode !== null)
      throw new Error(`Isolated API process exited with ${api.exitCode}`);
    await sleep(250);
  }
  assert(ready, 'QA API failed to start');
  let webReady = false;
  for (let i = 0; i < 80; i++) {
    try {
      const h = await globalThis.fetch(`${webBase}/`);
      if (h.ok) {
        webReady = true;
        break;
      }
    } catch {
      /* retry service startup */
    }
    if (web.exitCode !== null)
      throw new Error(`Isolated Vite preview exited with ${web.exitCode}`);
    await sleep(250);
  }
  assert(webReady, 'QA frontend failed to start');
  run(process.execPath, ['backend/scripts/integration-qa.js'], {
    ...qaEnv,
    API_BASE_URL: apiBase,
    ADMIN_EMAIL: qaEmail,
    ADMIN_PASSWORD: qaPassword,
  });
  const base = apiBase;
  async function request(method, path, body, token, expected = 200) {
    const res = await globalThis.fetch(`${base}/${path}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const text = await res.text();
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      throw Error(`${method} ${path} non-JSON ${res.status}`);
    }
    assert.equal(
      res.status,
      expected,
      `${method} ${path}: ${JSON.stringify(data)}`,
    );
    assert.match(res.headers.get('cache-control') ?? '', /(?:^|,)\s*no-store(?:\s*,|$)/);
    return data;
  }
  const login = await request(
    'POST',
    'login',
    { email: qaEmail, password: qaPassword },
    null,
  );
  const admin = login.token;
  const tag = randomUUID().slice(0, 8).toUpperCase(),
    key = (x) => `QA-${tag}-${x}`;
  const branchA = await request(
    'POST',
    'branches',
    { name: key('Branch A'), code: key('BA') },
    admin,
    201,
  );
  const branchB = await request(
    'POST',
    'branches',
    { name: key('Branch B'), code: key('BB') },
    admin,
    201,
  );
  const net = await request(
    'POST',
    'networks',
    { name: key('Network'), code: key('NET'), lowStock: '0' },
    admin,
    201,
  );
  const simA = await request(
    'POST',
    'sims',
    { number: `93${Date.now()}1`, networkId: net.id },
    admin,
    201,
  );
  const simB = await request(
    'POST',
    'sims',
    { number: `93${Date.now()}2`, networkId: net.id },
    admin,
    201,
  );
  const agencyA = await request(
    'POST',
    'agencies',
    { name: key('Agency A'), code: key('AA'), branchId: branchA.id },
    admin,
    201,
  );
  const agencyB = await request(
    'POST',
    'agencies',
    { name: key('Agency B'), code: key('AB'), branchId: branchB.id },
    admin,
    201,
  );
  const stockA = await request(
    'POST',
    'stocks',
    {
      code: key('Stock A'),
      simId: simA.id,
      branchId: branchA.id,
      agencyId: agencyA.id,
    },
    admin,
    201,
  );
  const stockB = await request(
    'POST',
    'stocks',
    {
      code: key('Stock B'),
      simId: simB.id,
      branchId: branchB.id,
      agencyId: agencyB.id,
    },
    admin,
    201,
  );
  const supplier = await request(
    'POST',
    'suppliers',
    { name: key('Supplier'), phone: '0700000000' },
    admin,
    201,
  );
  const customerA = await request(
    'POST',
    'customers',
    {
      name: key('Customer A'),
      phone: '0700000001',
      creditLimit: '500',
      branchId: branchA.id,
      agencyId: agencyA.id,
    },
    admin,
    201,
  );
  const customerB = await request(
    'POST',
    'customers',
    {
      name: key('Customer B'),
      phone: '0700000002',
      creditLimit: '500',
      branchId: branchB.id,
      agencyId: agencyB.id,
    },
    admin,
    201,
  );
  await request(
    'POST',
    'finance',
    {
      kind: 'CAPITAL',
      currency: 'AFN',
      amount: '100000',
      reference: key('Capital'),
      note: 'QA funding',
    },
    admin,
    201,
  );
  await request(
    'POST',
    'purchases',
    {
      reference: key('Purchase A'),
      supplierId: supplier.id,
      stockId: stockA.id,
      amount: '100',
      cost: '10000',
      paid: '0',
    },
    admin,
    201,
  );
  await request(
    'POST',
    'purchases',
    {
      reference: key('Purchase B'),
      supplierId: supplier.id,
      stockId: stockB.id,
      amount: '100',
      cost: '10000',
      paid: '0',
    },
    admin,
    201,
  );
  const branchUser = await request(
    'POST',
    'users',
    {
      name: key('Branch manager'),
      email: `bm-${tag}@qa.test`,
      password: `${tag}BranchManager!123`,
      role: 'BRANCH_MANAGER',
      branchId: branchA.id,
    },
    admin,
    201,
  );
  const agencyUser = await request(
    'POST',
    'users',
    {
      name: key('Agency user'),
      email: `agency-${tag}@qa.test`,
      password: `${tag}AgencyUser!123`,
      role: 'AGENCY',
      agencyId: agencyA.id,
    },
    admin,
    201,
  );
  const otherAgencyUser = await request(
    'POST',
    'users',
    {
      name: key('Other agency user'),
      email: `agency2-${tag}@qa.test`,
      password: `${tag}AgencyUser2!123`,
      role: 'AGENCY',
      agencyId: agencyB.id,
    },
    admin,
    201,
  );
  const tokenFor = async (email, password) =>
    (await request('POST', 'login', { email, password }, null)).token;
  const branchToken = await tokenFor(
      branchUser.email,
      `${tag}BranchManager!123`,
    ),
    agencyToken = await tokenFor(agencyUser.email, `${tag}AgencyUser!123`),
    otherAgencyToken = await tokenFor(
      otherAgencyUser.email,
      `${tag}AgencyUser2!123`,
    );
  const branchRows = await request('GET', 'stocks', null, branchToken);
  assert.deepEqual(
    branchRows.rows.map((x) => x.id),
    [stockA.id],
  );
  assert.equal(
    (await request('GET', `stocks/${stockB.id}`, null, branchToken, 404)).error,
    'Record not found',
  );
  await request(
    'PUT',
    `stocks/${stockB.id}`,
    { code: key('tamper') },
    branchToken,
    403,
  );
  const agencyRows = await request('GET', 'stocks', null, agencyToken);
  assert.deepEqual(
    agencyRows.rows.map((x) => x.id),
    [stockA.id],
  );
  assert(!Object.hasOwn(agencyRows.rows[0], 'value'));
  assert.deepEqual(
    (await request('GET', 'agencies', null, branchToken)).rows.map((x) => x.id),
    [agencyA.id],
  );
  await request('GET', `customers/${customerB.id}`, null, agencyToken, 404);
  await request(
    'PUT',
    `customers/${customerB.id}`,
    { name: key('foreign edit') },
    agencyToken,
    404,
  );
  await request('GET', `stocks/${stockB.id}`, null, agencyToken, 404);
  const agencyNetwork = await request('GET', 'networks', null, agencyToken);
  assert.equal(
    agencyNetwork.rows.find((x) => x.id === net.id).available,
    '10000',
  );
  const agencyCustomers = await request('GET', 'customers', null, agencyToken);
  assert.deepEqual(
    agencyCustomers.rows.map((x) => x.id),
    [customerA.id],
  );
  const agencyStatement = await request('GET', 'statements', null, agencyToken);
  assert.deepEqual(
    agencyStatement.customers.map((row) => row.id),
    [customerA.id],
  );
  assert.equal(agencyStatement.currency, 'AFN');
  assert.equal(
    (
      await request(
        'GET',
        `statements/customers/${customerA.id}`,
        null,
        agencyToken,
      )
    ).customer.id,
    customerA.id,
  );
  await request(
    'GET',
    `statements/customers/${customerB.id}`,
    null,
    agencyToken,
    404,
  );
  await request(
    'GET',
    `statements/suppliers/${supplier.id}`,
    null,
    agencyToken,
    403,
  );
  await request(
    'GET',
    `statements?branchId=${branchB.id}`,
    null,
    agencyToken,
    403,
  );
  assert.deepEqual(
    (await request('GET', 'statements', null, branchToken)).customers.map(
      (row) => row.id,
    ),
    [customerA.id],
  );
  await request('GET', 'purchases', null, agencyToken, 403);
  await request('GET', 'journals', null, agencyToken, 403);
  await request('GET', 'reports', null, agencyToken, 403);
  await request(
    'POST',
    'sales',
    {
      reference: key('Agency sale'),
      customerId: customerB.id,
      stockId: stockA.id,
      destination: '0700000003',
      kind: 'TOPUP',
      amount: '1',
      price: '5',
      paid: '5',
    },
    agencyToken,
    403,
  );
  const sale = await request(
    'POST',
    'sales',
    {
      reference: key('Agency sale good'),
      customerId: customerA.id,
      stockId: stockA.id,
      destination: '0700000004',
      kind: 'TOPUP',
      amount: '1',
      price: '5',
      paid: '5',
    },
    agencyToken,
    201,
  );
  assert(!Object.hasOwn(sale, 'cost'));
  assert(!Object.hasOwn(sale, 'paid'));
  await request(
    'POST',
    `sales/${sale.id}/resolve`,
    { status: 'SUCCESS', providerReference: key('Not agency resolver') },
    agencyToken,
    403,
  );
  await request(
    'POST',
    'sales',
    {
      reference: key('Branch cross stock'),
      customerId: customerA.id,
      stockId: stockB.id,
      destination: '0700000005',
      kind: 'TOPUP',
      amount: '1',
      price: '5',
      paid: '5',
    },
    branchToken,
    403,
  );
  assert.equal(
    (await request('GET', 'dashboard', null, agencyToken)).available,
    '9900',
  );
  const noAssignment = await request(
    'POST',
    'users',
    {
      name: key('Missing assignment'),
      email: `missing-${tag}@qa.test`,
      password: `${tag}MissingAssignment!`,
      role: 'AGENCY',
    },
    admin,
    400,
  );
  assert.match(noAssignment.error, /Invalid required text|Agency assignment/i);
  assert.equal(
    (await request('DELETE', `users/${agencyUser.id}`, null, admin, 200))
      .archived,
    true,
  );
  await request('GET', 'me', null, agencyToken, 401);
  await request('GET', 'me', null, otherAgencyToken, 200);
  await request('PUT', `users/${login.user.id}`, { active: false }, admin, 409);
  const draftFields = {
    customerId: customerA.id,
    stockId: stockA.id,
    destination: '0700000006',
    kind: 'TOPUP',
    amount: '1',
    price: '5',
    paid: '5',
  };
  const disposableDraft = await request(
    'POST',
    'sales',
    { ...draftFields, reference: key('Draft delete'), draft: true },
    admin,
    201,
  );
  assert.equal(disposableDraft.status, 'DRAFT');
  assert.equal(disposableDraft.canEditDraft, true);
  await request(
    'PUT',
    `sales/${disposableDraft.id}`,
    draftFields,
    branchToken,
    404,
  );
  await request(
    'PUT',
    `sales/${disposableDraft.id}`,
    { ...draftFields, price: '6' },
    admin,
  );
  await request('DELETE', `sales/${disposableDraft.id}`, null, admin);
  await request('GET', `sales/${disposableDraft.id}`, null, admin, 404);
  const submittedDraft = await request(
    'POST',
    'sales',
    { ...draftFields, reference: key('Draft submit'), draft: true },
    admin,
    201,
  );
  assert.equal(
    (await request('POST', `sales/${submittedDraft.id}/submit`, {}, admin))
      .status,
    'PENDING',
  );
  await request('DELETE', `sales/${submittedDraft.id}`, null, admin, 409);
  // History-bearing master records are deactivated, never hard-deleted.
  await request(
    'POST',
    `sales/${sale.id}/resolve`,
    { status: 'SUCCESS', providerReference: key('Admin resolve') },
    admin,
    200,
  );
  assert.equal(
    (await request('DELETE', `customers/${customerA.id}`, null, admin, 200))
      .archived,
    true,
  );
  assert.equal(
    (await request('DELETE', `suppliers/${supplier.id}`, null, admin, 200))
      .archived,
    true,
  );
  const archiveNetwork = await request(
    'POST',
    'networks',
    { name: key('Archive network'), code: key('Archive network code') },
    admin,
    201,
  );
  const archiveSim = await request(
    'POST',
    'sims',
    { number: `93${Date.now()}5`, networkId: archiveNetwork.id },
    admin,
    201,
  );
  await request(
    'POST',
    'packages',
    {
      name: key('Archive package'),
      networkId: archiveNetwork.id,
      price: '1',
      validity: 'day',
      dataAllowance: '1',
    },
    admin,
    201,
  );
  await request(
    'POST',
    'stocks',
    { code: key('Archive stock'), simId: archiveSim.id, branchId: branchB.id },
    admin,
    201,
  );
  assert.equal(
    (await request('DELETE', `sims/${archiveSim.id}`, null, admin, 200))
      .archived,
    true,
  );
  assert.equal(
    (await request('DELETE', `networks/${archiveNetwork.id}`, null, admin, 200))
      .archived,
    true,
  );
  const historyEmployee = await request(
    'POST',
    'employees',
    { name: key('History employee'), salary: '100' },
    admin,
    201,
  );
  await request(
    'POST',
    'finance',
    {
      kind: 'SALARY_ACCRUAL',
      currency: 'AFN',
      amount: '1',
      reference: key('Salary accrual'),
      note: 'QA',
      partyId: historyEmployee.id,
    },
    admin,
    201,
  );
  assert.equal(
    (
      await request(
        'DELETE',
        `employees/${historyEmployee.id}`,
        null,
        admin,
        200,
      )
    ).archived,
    true,
  );
  assert.equal(
    (await request('DELETE', `agencies/${agencyA.id}`, null, admin, 200))
      .archived,
    true,
  );
  assert.equal(
    (await request('DELETE', `branches/${branchA.id}`, null, admin, 200))
      .archived,
    true,
  );
  assert.equal(
    (await request('DELETE', `stocks/${stockA.id}`, null, admin)).archived,
    true,
  );
  const cancelledSale = await request(
    'POST',
    'sales',
    {
      reference: key('Cancel sale'),
      customerId: customerB.id,
      stockId: stockB.id,
      destination: '0700000005',
      kind: 'TOPUP',
      amount: '1',
      price: '5',
      paid: '5',
    },
    admin,
    201,
  );
  await request('POST', `sales/${cancelledSale.id}/cancel`, {}, admin, 400);
  await request(
    'POST',
    `sales/${cancelledSale.id}/cancel`,
    { reason: 'Cross role' },
    otherAgencyToken,
    403,
  );
  assert.equal(
    (
      await request(
        'POST',
        `sales/${cancelledSale.id}/cancel`,
        { reason: 'Customer cancelled' },
        admin,
      )
    ).status,
    'CANCELLED',
  );
  await request(
    'POST',
    `sales/${cancelledSale.id}/cancel`,
    { reason: 'Duplicate' },
    admin,
    409,
  );
  const expense = await request(
    'POST',
    'finance',
    {
      kind: 'EXPENSE',
      currency: 'AFN',
      amount: '1',
      reference: key('Reverse expense'),
      note: 'QA',
    },
    admin,
    201,
  );
  assert.equal((await request('GET', 'reconciliation', null, admin)).total, 0);
  await request('GET', 'reconciliation', null, otherAgencyToken, 403);
  await request('GET', `stocks?sort=value`, null, otherAgencyToken, 400);
  assert.equal(
    (
      await request(
        'GET',
        `stocks?agencyId=${agencyA.id}`,
        null,
        otherAgencyToken,
      )
    ).total,
    0,
  );
  await request(
    'GET',
    `dashboard?branchId=${branchA.id}`,
    null,
    otherAgencyToken,
    403,
  );
  const branchFilter = await request(
    'GET',
    `dashboard?branchId=${branchB.id}&date=2000-01-01`,
    null,
    admin,
  );
  assert.equal(branchFilter.date, '2000-01-01');
  assert.equal(branchFilter.sales, '0');
  const filtered = await request(
    'GET',
    `networks?q=${tag}&pageSize=1&sort=name&order=asc`,
    null,
    admin,
  );
  assert.equal(filtered.rows.length, 1);
  assert(filtered.total >= 2);
  const legacyUser = await prisma.user.create({
    data: {
      name: key('Legacy user'),
      email: `legacy-${tag}@qa.test`,
      passwordHash: passwordHash(`${tag}LegacyPass!123`),
      role: 'AGENCY',
    },
  });
  const legacyCustomer = await prisma.customer.create({
    data: {
      name: key('Legacy customer'),
      creditLimit: 0n,
    },
  });
  const missing = await request('GET', 'admin/legacy-assignments', null, admin);
  assert(missing.users.some((row) => row.id === legacyUser.id));
  assert(missing.customers.some((row) => row.id === legacyCustomer.id));
  await request('GET', 'admin/legacy-assignments', null, branchToken, 403);
  await request(
    'POST',
    `admin/legacy-assignments/users/${legacyUser.id}`,
    {
      agencyId: agencyB.id,
      reason: 'QA verified assignment',
    },
    admin,
  );
  const legacyBranch = await request(
    'POST',
    'branches',
    {
      name: key('Legacy branch'),
      code: key('LB'),
    },
    admin,
    201,
  );
  await request(
    'POST',
    `admin/legacy-assignments/customers/${legacyCustomer.id}`,
    {
      branchId: legacyBranch.id,
      agencyId: agencyB.id,
      reason: 'QA mismatch',
    },
    admin,
    400,
  );
  const assignedCustomer = await request(
    'POST',
    `admin/legacy-assignments/customers/${legacyCustomer.id}`,
    {
      branchId: branchB.id,
      agencyId: agencyB.id,
      reason: 'QA verified assignment',
    },
    admin,
  );
  assert.equal(assignedCustomer.branchId, branchB.id);
  await request(
    'POST',
    `admin/legacy-assignments/customers/${legacyCustomer.id}`,
    {
      branchId: branchB.id,
      reason: 'Duplicate',
    },
    admin,
    409,
  );
  const managerPassword = `${tag}Approver!123`;
  const approver = await request(
    'POST',
    'users',
    {
      name: key('Approver'),
      email: `approver-${tag}@qa.test`,
      password: managerPassword,
      role: 'MANAGER',
    },
    admin,
    201,
  );
  const managerToken = (
    await request(
      'POST',
      'login',
      {
        email: approver.email,
        password: managerPassword,
      },
      null,
    )
  ).token;
  async function configureReversalPolicy(
    operationType,
    currency = 'AFN',
    enabled = true,
    approverRoles = ['MANAGER'],
  ) {
    return request(
      'PUT',
      'approval-policy',
      {
        kind: `REVERSAL_${operationType}`,
        currency,
        enabled,
        threshold: null,
        approverRoles,
        reason: `QA ${operationType} reversal policy`,
        password: qaPassword,
      },
      admin,
    );
  }
  await configureReversalPolicy('EXPENSE');
  await configureReversalPolicy('EXPENSE', 'USD', true, ['ADMIN']);
  const usdReversalPolicy = await request(
    'GET',
    'approval-policy?kind=REVERSAL_EXPENSE&currency=USD',
    null,
    admin,
  );
  assert.deepEqual(usdReversalPolicy.approverRoles, ['ADMIN']);
  await request(
    'POST',
    `finance/${expense.id}/reverse`,
    { reason: 'Unapproved access' },
    otherAgencyToken,
    403,
  );
  const originalExpenseJournal = await prisma.journal.findUnique({
    where: { reference: `FIN:${expense.reference}` },
    include: { lines: true },
  });
  const journalCountBeforeReversal = await prisma.journal.count();
  const financeReversalReference = `REV:FIN:${expense.reference}`;
  const expenseReversal = await request(
    'POST',
    `finance/${expense.id}/reverse`,
    { reason: 'Synthetic expense correction' },
    admin,
    202,
  );
  assert.equal(expenseReversal.kind, 'REVERSAL');
  assert.equal(expenseReversal.status, 'PENDING');
  assert.equal(await prisma.journal.count(), journalCountBeforeReversal);
  assert.equal(
    await prisma.journal.findUnique({
      where: { reference: financeReversalReference },
    }),
    null,
  );
  const pendingFinanceRow = await request(
    'GET',
    `finance?q=${encodeURIComponent(expense.reference)}`,
    null,
    admin,
  );
  assert.equal(pendingFinanceRow.rows[0].pendingReversal, true);
  await request(
    'POST',
    `finance/${expense.id}/reverse`,
    { reason: 'Duplicate request' },
    admin,
    409,
  );
  await request(
    'POST',
    `approvals/${expenseReversal.id}/approve`,
    { reason: 'Self approval' },
    admin,
    403,
  );
  await request(
    'POST',
    `approvals/${expenseReversal.id}/approve`,
    { reason: 'Unauthorized approval' },
    otherAgencyToken,
    403,
  );
  const expenseReversalApproval = await request(
    'POST',
    `approvals/${expenseReversal.id}/approve`,
    { reason: 'Reviewed correction' },
    managerToken,
  );
  assert.equal(expenseReversalApproval.request.status, 'APPROVED');
  const reversedExpenseJournal = await prisma.journal.findUnique({
    where: { reference: financeReversalReference },
    include: { lines: true },
  });
  const originalExpenseAfter = await prisma.journal.findUnique({
    where: { reference: `FIN:${expense.reference}` },
    include: { lines: true },
  });
  assert.equal(originalExpenseAfter.id, originalExpenseJournal.id);
  assert.deepEqual(
    originalExpenseAfter.lines.map(({ account, partyId, debit, credit }) => ({
      account,
      partyId,
      debit,
      credit,
    })),
    originalExpenseJournal.lines.map(({ account, partyId, debit, credit }) => ({
      account,
      partyId,
      debit,
      credit,
    })),
  );
  assert.deepEqual(
    reversedExpenseJournal.lines.map(({ account, partyId, debit, credit }) => ({
      account,
      partyId,
      debit,
      credit,
    })),
    originalExpenseJournal.lines.map(({ account, partyId, debit, credit }) => ({
      account,
      partyId,
      debit: credit,
      credit: debit,
    })),
  );
  assert.equal(
    reversedExpenseJournal.lines.reduce(
      (total, line) => total + line.debit - line.credit,
      0n,
    ),
    0n,
  );
  assert.equal(await prisma.journal.count(), journalCountBeforeReversal + 1);
  await request(
    'POST',
    `approvals/${expenseReversal.id}/approve`,
    { reason: 'Duplicate approval' },
    managerToken,
    409,
  );
  for (const decision of ['reject', 'cancel']) {
    const operation = await request(
      'POST',
      'finance',
      {
        kind: 'EXPENSE',
        currency: 'AFN',
        amount: '1',
        reference: key(`Reversal ${decision}`),
        note: 'QA',
      },
      admin,
      201,
    );
    const pending = await request(
      'POST',
      `finance/${operation.id}/reverse`,
      { reason: 'QA terminal decision' },
      admin,
      202,
    );
    const countBeforeDecision = await prisma.journal.count();
    await request(
      'POST',
      `approvals/${pending.id}/${decision}`,
      { reason: `QA ${decision}` },
      decision === 'cancel' ? admin : managerToken,
    );
    assert.equal(await prisma.journal.count(), countBeforeDecision);
    await request(
      'POST',
      `approvals/${pending.id}/approve`,
      { reason: 'Already terminal' },
      managerToken,
      409,
    );
  }
  const concurrentExpense = await request(
    'POST',
    'finance',
    {
      kind: 'EXPENSE',
      currency: 'AFN',
      amount: '1',
      reference: key('Concurrent reversal'),
      note: 'QA',
    },
    admin,
    201,
  );
  const concurrentReversal = await request(
    'POST',
    `finance/${concurrentExpense.id}/reverse`,
    { reason: 'Concurrent reversal test' },
    admin,
    202,
  );
  const concurrentReversalDecisions = await Promise.all(
    [1, 2].map(() =>
      globalThis.fetch(`${base}/approvals/${concurrentReversal.id}/approve`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${managerToken}`,
        },
        body: JSON.stringify({ reason: 'Concurrent approval test' }),
      }),
    ),
  );
  assert.equal(
    concurrentReversalDecisions.filter((response) => response.ok).length,
    1,
  );
  assert.equal(
    concurrentReversalDecisions.filter((response) => response.status === 409)
      .length,
    1,
  );
  assert.ok(
    await prisma.journal.findUnique({
      where: { reference: `REV:FIN:${concurrentExpense.reference}` },
    }),
  );
  await configureReversalPolicy('SALARY_ACCRUAL');
  const salaryAccrual = await prisma.financeOperation.findUnique({
    where: { reference: key('Salary accrual') },
  });
  const salaryReversal = await request(
    'POST',
    `finance/${salaryAccrual.id}/reverse`,
    { reason: 'QA insufficient payable balance' },
    admin,
    202,
  );
  await request(
    'POST',
    'finance',
    {
      kind: 'SALARY_PAYMENT',
      currency: 'AFN',
      amount: '1',
      reference: key('Clear payable before reversal approval'),
      note: 'QA',
      partyId: historyEmployee.id,
    },
    admin,
    201,
  );
  await request(
    'POST',
    `approvals/${salaryReversal.id}/approve`,
    { reason: 'Should fail after payable changed' },
    managerToken,
    409,
  );
  await request(
    'POST',
    `approvals/${salaryReversal.id}/reject`,
    { reason: 'Close failed request' },
    managerToken,
  );
  await request(
    'PUT',
    'approval-policy',
    {
      kind: 'SALE',
      currency: 'AFN',
      enabled: true,
      threshold: null,
      approverRoles: ['MANAGER'],
      reason: 'Synthetic sale approval',
      password: qaPassword,
    },
    admin,
  );
  const beforeSaleApproval = await request(
    'GET',
    `stocks/${stockB.id}`,
    null,
    admin,
  );
  const saleInput = {
    customerId: customerB.id,
    stockId: stockB.id,
    destination: '0700000009',
    kind: 'TOPUP',
    amount: '1',
    price: '10',
    paid: '10',
  };
  const awaitingSale = await request(
    'POST',
    'sales',
    { ...saleInput, reference: key('Approval sale') },
    admin,
    201,
  );
  assert.equal(awaitingSale.status, 'AWAITING_APPROVAL');
  assert.equal(
    (await request('GET', `stocks/${stockB.id}`, null, admin)).available,
    beforeSaleApproval.available,
  );
  const insufficientSale = await request(
    'POST',
    'sales',
    { ...saleInput, amount: '999999', reference: key('Approval stock change') },
    admin,
    201,
  );
  await request(
    'POST',
    'sales',
    {
      ...saleInput,
      reference: key('Sale consumes reserved stock'),
      amount: '1',
    },
    admin,
    201,
  );
  const insufficientSaleRequest = (
    await request(
      'GET',
      `approvals?q=${encodeURIComponent(insufficientSale.reference)}`,
      null,
      admin,
    )
  ).rows[0];
  await request(
    'POST',
    `approvals/${insufficientSaleRequest.id}/approve`,
    { reason: 'Insufficient stock' },
    managerToken,
    400,
  );
  await request(
    'POST',
    `approvals/${insufficientSaleRequest.id}/cancel`,
    { reason: 'Cleanup' },
    admin,
  );
  const creditSale = await request(
    'POST',
    'sales',
    {
      ...saleInput,
      price: '1',
      paid: '0',
      reference: key('Approval credit change'),
    },
    admin,
    201,
  );
  const creditRequest = (
    await request(
      'GET',
      `approvals?q=${encodeURIComponent(creditSale.reference)}`,
      null,
      admin,
    )
  ).rows[0];
  await request(
    'PUT',
    `customers/${customerB.id}`,
    { creditLimit: '0' },
    admin,
  );
  await request(
    'POST',
    `approvals/${creditRequest.id}/approve`,
    { reason: 'Credit changed' },
    managerToken,
    400,
  );
  await request(
    'PUT',
    `customers/${customerB.id}`,
    { creditLimit: '500' },
    admin,
  );
  await request(
    'POST',
    `approvals/${creditRequest.id}/cancel`,
    { reason: 'Cleanup' },
    admin,
  );
  const raceSale = await request(
    'POST',
    'sales',
    { ...saleInput, reference: key('Period race sale') },
    admin,
    201,
  );
  await prisma.sale.update({
    where: { id: raceSale.id },
    data: { createdAt: new Date('2018-01-15T00:00:00Z') },
  });
  const raceRequest = (
    await request(
      'GET',
      `approvals?q=${encodeURIComponent(raceSale.reference)}`,
      null,
      admin,
    )
  ).rows[0];
  const raceCalls = await Promise.all([
    globalThis.fetch(`${base}/approvals/${raceRequest.id}/approve`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${managerToken}`,
      },
      body: JSON.stringify({ reason: 'Concurrent close approval' }),
    }),
    globalThis.fetch(`${base}/periods/close`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${admin}`,
      },
      body: JSON.stringify({
        startsAt: '2018-01-01',
        endsAt: '2018-02-01',
        reason: 'Concurrent close QA',
      }),
    }),
  ]);
  assert.notEqual(
    raceCalls.filter((response) => response.ok).length,
    2,
    'Approval and close must not both succeed',
  );
  assert(
    raceCalls.some((response) => response.ok),
    'One of approval or close should succeed',
  );
  const raceSaleAfterDecision = await request(
    'GET',
    `sales/${raceSale.id}`,
    null,
    admin,
  );
  await request(
    'POST',
    `sales/${awaitingSale.id}/resolve`,
    { status: 'SUCCESS', providerReference: key('Unapproved provider') },
    admin,
    409,
  );
  const saleRequest = (
    await request(
      'GET',
      `approvals?q=${encodeURIComponent(awaitingSale.reference)}`,
      null,
      admin,
    )
  ).rows[0];
  await request(
    'POST',
    `approvals/${saleRequest.id}/approve`,
    { reason: 'Self approval' },
    admin,
    403,
  );
  await request(
    'POST',
    `approvals/${saleRequest.id}/approve`,
    { reason: 'Unauthorized' },
    otherAgencyToken,
    403,
  );
  assert.equal(
    (
      await request(
        'POST',
        `approvals/${saleRequest.id}/approve`,
        { reason: 'Synthetic manager approval' },
        managerToken,
      )
    ).operation.status,
    'PENDING',
  );
  await request(
    'POST',
    `approvals/${saleRequest.id}/approve`,
    { reason: 'Duplicate' },
    managerToken,
    409,
  );
  await request(
    'POST',
    `sales/${awaitingSale.id}/cancel`,
    { reason: 'Release synthetic reservation' },
    admin,
  );
  const rejectedSale = await request(
    'POST',
    'sales',
    { ...saleInput, reference: key('Rejected approval sale') },
    admin,
    201,
  );
  const rejectedSaleRequest = (
    await request(
      'GET',
      `approvals?q=${encodeURIComponent(rejectedSale.reference)}`,
      null,
      admin,
    )
  ).rows[0];
  await request(
    'POST',
    `approvals/${rejectedSaleRequest.id}/reject`,
    { reason: 'Synthetic rejection' },
    managerToken,
  );
  assert.equal(
    (await request('GET', `sales/${rejectedSale.id}`, null, admin)).status,
    'CANCELLED',
  );
  const cancelledApprovalSale = await request(
    'POST',
    'sales',
    { ...saleInput, reference: key('Cancelled approval sale') },
    admin,
    201,
  );
  const cancelledApprovalSaleRequest = (
    await request(
      'GET',
      `approvals?q=${encodeURIComponent(cancelledApprovalSale.reference)}`,
      null,
      admin,
    )
  ).rows[0];
  await request(
    'POST',
    `approvals/${cancelledApprovalSaleRequest.id}/cancel`,
    { reason: 'Synthetic cancellation' },
    admin,
  );
  assert.equal(
    (await request('GET', `sales/${cancelledApprovalSale.id}`, null, admin))
      .status,
    'CANCELLED',
  );
  assert.equal(
    BigInt(
      (await request('GET', `stocks/${stockB.id}`, null, admin)).available,
    ),
    BigInt(beforeSaleApproval.available) -
      (raceSaleAfterDecision.status === 'PENDING' ? 100n : 0n),
  );
  await request(
    'PUT',
    'approval-policy',
    {
      kind: 'SALE',
      currency: 'AFN',
      enabled: false,
      threshold: null,
      approverRoles: ['MANAGER'],
      reason: 'Synthetic test complete',
      password: qaPassword,
    },
    admin,
  );
  await request(
    'PUT',
    'approval-policy',
    {
      kind: 'TRANSFER',
      currency: 'AFN',
      enabled: true,
      threshold: null,
      approverRoles: ['MANAGER'],
      reason: 'Synthetic transfer policy',
      password: qaPassword,
    },
    admin,
  );
  const transferDestination = await request(
    'POST',
    'stocks',
    {
      code: key('Approval destination'),
      simId: simB.id,
      branchId: branchB.id,
      agencyId: agencyB.id,
    },
    admin,
    201,
  );
  const sourceBefore = await request('GET', `stocks/${stockB.id}`, null, admin);
  const transferInput = {
    sourceId: stockB.id,
    destinationId: transferDestination.id,
    amount: '1',
  };
  const transferRequest = await request(
    'POST',
    'transfers',
    { ...transferInput, reference: key('Approval transfer') },
    admin,
    202,
  );
  assert.equal(
    (await request('GET', `stocks/${stockB.id}`, null, admin)).available,
    sourceBefore.available,
  );
  assert.equal(
    (await request('GET', `stocks/${transferDestination.id}`, null, admin))
      .available,
    '0',
  );
  await request(
    'POST',
    `approvals/${transferRequest.id}/approve`,
    { reason: 'self' },
    admin,
    403,
  );
  await request(
    'POST',
    `approvals/${transferRequest.id}/approve`,
    { reason: 'unauthorized' },
    otherAgencyToken,
    403,
  );
  const decisions = await Promise.all(
    [1, 2].map(() =>
      globalThis.fetch(`${base}/approvals/${transferRequest.id}/approve`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${managerToken}`,
        },
        body: JSON.stringify({ reason: 'Concurrent QA review' }),
      }),
    ),
  );
  assert.deepEqual(
    decisions.map((response) => response.status).sort(),
    [200, 409],
  );
  assert.equal(
    BigInt(sourceBefore.available) -
      BigInt(
        (await request('GET', `stocks/${stockB.id}`, null, admin)).available,
      ),
    100n,
  );
  assert.equal(
    (await request('GET', `stocks/${transferDestination.id}`, null, admin))
      .available,
    '100',
  );
  await request(
    'POST',
    `approvals/${transferRequest.id}/approve`,
    { reason: 'duplicate' },
    managerToken,
    409,
  );
  for (const decision of ['reject', 'cancel']) {
    const pending = await request(
      'POST',
      'transfers',
      { ...transferInput, reference: key(`Transfer ${decision}`) },
      admin,
      202,
    );
    await request(
      'POST',
      `approvals/${pending.id}/${decision}`,
      { reason: 'Synthetic decision' },
      decision === 'cancel' ? admin : managerToken,
    );
    await request(
      'POST',
      `approvals/${pending.id}/approve`,
      { reason: 'after decision' },
      managerToken,
      409,
    );
  }
  const excessive = await request(
    'POST',
    'transfers',
    {
      ...transferInput,
      amount: '90',
      reference: key('Transfer insufficient later'),
    },
    admin,
    202,
  );
  await request(
    'POST',
    'sales',
    {
      customerId: customerB.id,
      stockId: stockB.id,
      destination: '0700000009',
      kind: 'TOPUP',
      amount: '20',
      price: '20',
      paid: '20',
      reference: key('Consume transfer stock'),
    },
    admin,
    201,
  );
  await request(
    'POST',
    `approvals/${excessive.id}/approve`,
    { reason: 'insufficient stock' },
    managerToken,
    400,
  );
  await request(
    'POST',
    `approvals/${excessive.id}/cancel`,
    { reason: 'Clean up pending' },
    admin,
  );
  const closedTransfer = await request(
    'POST',
    'transfers',
    { ...transferInput, reference: key('Closed period transfer') },
    admin,
    202,
  );
  await prisma.approvalRequest.update({
    where: { id: closedTransfer.id },
    data: { createdAt: new Date('2017-01-15T00:00:00Z') },
  });
  await request(
    'POST',
    'periods/close',
    {
      startsAt: '2017-01-01',
      endsAt: '2017-02-01',
      reason: 'Synthetic transfer period close',
    },
    admin,
    409,
  );
  assert.equal(await prisma.accountingPeriod.count({ where: { startsAt: new Date('2017-01-01T00:00:00Z'), endsAt: new Date('2017-02-01T00:00:00Z') } }), 0, 'pending approvals prevent normal closing');
  // Simulate an imported legacy close using the isolated fixture connection.
  // The approval must still revalidate its period, even when a legacy close
  // predates the pending-approval gate.
  await prisma.accountingPeriod.create({ data: {
    startsAt: new Date('2017-01-01T00:00:00Z'),
    endsAt: new Date('2017-02-01T00:00:00Z'),
    closedById: login.user.id,
    reason: 'Synthetic imported close: approval-time revalidation', snapshot: {},
  } });
  await request(
    'POST',
    `approvals/${closedTransfer.id}/approve`,
    { reason: 'Closed period' },
    managerToken,
    409,
  );
  await request(
    'POST',
    `approvals/${closedTransfer.id}/cancel`,
    { reason: 'Resolve imported pending transfer after closed-period check' },
    admin,
  );
  await request(
    'PUT',
    'approval-policy',
    {
      kind: 'TRANSFER',
      currency: 'AFN',
      enabled: false,
      threshold: null,
      approverRoles: ['MANAGER'],
      reason: 'Synthetic transfer complete',
      password: qaPassword,
    },
    admin,
  );
  if (process.env.SALES_APPROVAL_ONLY === '1') {
    stop();
    await prisma.$disconnect();
    console.log(`PASS targeted sale approval ${qaName}`);
    process.exit(0);
  }
  const approvalSupplier = await request(
    'POST',
    'suppliers',
    { name: key('Approval supplier'), phone: '0700000999' },
    admin,
    201,
  );
  await request(
    'PUT',
    'approval-policy',
    {
      kind: 'PURCHASE',
      currency: 'AFN',
      enabled: true,
      threshold: null,
      approverRoles: ['MANAGER'],
      reason: 'Synthetic purchase approval',
      password: qaPassword,
    },
    admin,
  );
  const stockBeforeApproval = await request(
    'GET',
    `stocks/${stockB.id}`,
    null,
    admin,
  );
  const purchaseRequest = await request(
    'POST',
    'purchases',
    {
      reference: key('Approved purchase'),
      supplierId: approvalSupplier.id,
      stockId: stockB.id,
      amount: '1',
      cost: '100',
      paid: '0',
    },
    admin,
    202,
  );
  assert.equal(
    (await request('GET', `stocks/${stockB.id}`, null, admin)).available,
    stockBeforeApproval.available,
  );
  await request(
    'POST',
    `approvals/${purchaseRequest.id}/approve`,
    { reason: 'self approval' },
    admin,
    403,
  );
  assert.equal(
    (
      await request(
        'POST',
        `approvals/${purchaseRequest.id}/approve`,
        { reason: 'Synthetic review' },
        managerToken,
      )
    ).request.status,
    'APPROVED',
  );
  await request(
    'POST',
    `approvals/${purchaseRequest.id}/approve`,
    { reason: 'duplicate' },
    managerToken,
    409,
  );
  assert.equal(
    BigInt(
      (await request('GET', `stocks/${stockB.id}`, null, admin)).available,
    ) - BigInt(stockBeforeApproval.available),
    100n,
  );
  await request(
    'PUT',
    'approval-policy',
    {
      kind: 'PURCHASE',
      currency: 'AFN',
      enabled: false,
      threshold: null,
      approverRoles: ['MANAGER'],
      reason: 'Synthetic test complete',
      password: qaPassword,
    },
    admin,
  );
  await request(
    'PUT',
    'approval-policy',
    {
      kind: 'EXPENSE',
      currency: 'USD',
      enabled: true,
      threshold: '10',
      approverRoles: ['MANAGER'],
      reason: 'Synthetic per currency threshold',
      password: qaPassword,
    },
    admin,
  );
  assert.equal(
    (
      await request(
        'GET',
        'approval-policy?kind=EXPENSE&currency=USD',
        null,
        admin,
      )
    ).threshold,
    '1000',
  );
  const cancelRequest = await request(
    'POST',
    'finance',
    {
      kind: 'EXPENSE',
      currency: 'USD',
      amount: '10',
      reference: key('Cancelled USD expense'),
      note: 'Synthetic cancellation',
    },
    admin,
    202,
  );
  await request(
    'POST',
    `approvals/${cancelRequest.id}/cancel`,
    { reason: 'Not requester' },
    managerToken,
    403,
  );
  assert.equal(
    (
      await request(
        'POST',
        `approvals/${cancelRequest.id}/cancel`,
        { reason: 'Withdraw request' },
        admin,
      )
    ).request.status,
    'CANCELLED',
  );
  await request(
    'POST',
    `approvals/${cancelRequest.id}/approve`,
    { reason: 'Cannot approve cancelled' },
    managerToken,
    409,
  );
  assert.equal(
    (
      await request(
        'GET',
        `finance?q=${encodeURIComponent(cancelRequest.reference)}`,
        null,
        admin,
      )
    ).total,
    0,
  );
  await request(
    'PUT',
    'approval-policy',
    {
      enabled: true,
      threshold: null,
      approverRoles: ['MANAGER'],
      reason: 'QA dual control',
      password: qaPassword,
    },
    managerToken,
    403,
  );
  await request(
    'PUT',
    'approval-policy',
    {
      enabled: true,
      threshold: null,
      approverRoles: ['MANAGER'],
      reason: 'QA dual control',
      password: qaPassword,
    },
    admin,
  );
  const approval = await request(
    'POST',
    'finance',
    {
      kind: 'EXPENSE',
      currency: 'AFN',
      amount: '1',
      reference: key('Approved expense'),
      note: 'QA approval',
    },
    admin,
    202,
  );
  assert.equal(approval.status, 'PENDING');
  assert.equal(
    (
      await request(
        'GET',
        `finance?q=${encodeURIComponent(approval.reference)}`,
        null,
        admin,
      )
    ).total,
    0,
  );
  await request(
    'POST',
    `approvals/${approval.id}/approve`,
    { reason: 'Self approval' },
    admin,
    403,
  );
  const approved = await request(
    'POST',
    `approvals/${approval.id}/approve`,
    { reason: 'QA review' },
    managerToken,
  );
  assert.equal(approved.request.status, 'APPROVED');
  assert.equal(approved.operation.reference, approval.reference);
  await request(
    'POST',
    `approvals/${approval.id}/approve`,
    { reason: 'Duplicate' },
    managerToken,
    409,
  );
  const rejectedRequest = await request(
    'POST',
    'finance',
    {
      kind: 'EXPENSE',
      currency: 'AFN',
      amount: '1',
      reference: key('Rejected expense'),
      note: 'QA rejection',
    },
    admin,
    202,
  );
  assert.equal(
    (
      await request(
        'POST',
        `approvals/${rejectedRequest.id}/reject`,
        { reason: 'Not justified' },
        managerToken,
      )
    ).request.status,
    'REJECTED',
  );
  assert.equal(
    (
      await request(
        'GET',
        `finance?q=${encodeURIComponent(rejectedRequest.reference)}`,
        null,
        admin,
      )
    ).total,
    0,
  );
  await request(
    'PUT',
    'approval-policy',
    {
      enabled: false,
      threshold: null,
      approverRoles: ['MANAGER'],
      reason: 'QA workflow complete',
      password: qaPassword,
    },
    admin,
  );
  assert.equal(
    (await request('GET', 'commission-policy', null, admin)).enabled,
    false,
  );
  const commissionEmployee = await request(
    'POST',
    'employees',
    {
      name: key('Commission employee'),
      phone: '0700000007',
      salary: '100',
      active: true,
    },
    admin,
    201,
  );
  const commissionPassword = `${tag}CommissionSales!123`;
  const commissionSalesUser = await request(
    'POST',
    'users',
    {
      name: key('Commission seller'),
      email: `commission-${tag}@qa.test`,
      password: commissionPassword,
      role: 'SALES',
      employeeId: commissionEmployee.id,
    },
    admin,
    201,
  );
  const commissionToken = (
    await request(
      'POST',
      'login',
      {
        email: commissionSalesUser.email,
        password: commissionPassword,
      },
      null,
    )
  ).token;
  const contractTargets = [
    ['NETWORK', net.id, 100],
    ['AGENCY', agencyB.id, 200],
    ['EMPLOYEE', commissionEmployee.id, 300],
  ];
  for (const [targetType, targetId, rateBps] of contractTargets) {
    const contract = await request(
      'POST',
      'commission-contracts',
      {
        targetType,
        targetId,
        rateBps,
        reason: 'Synthetic QA rate',
      },
      admin,
      201,
    );
    await request(
      'POST',
      `commission-contracts/${contract.id}/approve`,
      { reason: 'Self approval' },
      admin,
      403,
    );
    await request(
      'POST',
      `commission-contracts/${contract.id}/approve`,
      { reason: 'Synthetic QA approval' },
      managerToken,
    );
  }
  await request(
    'PUT',
    'commission-policy',
    {
      enabled: true,
      basis: 'SALE_PRICE',
      rounding: 'HALF_UP',
      reason: 'Synthetic QA policy only',
      password: qaPassword,
    },
    admin,
  );
  const commissionSale = await request(
    'POST',
    'sales',
    {
      reference: key('Commission sale'),
      customerId: customerB.id,
      stockId: stockB.id,
      destination: '0700000008',
      kind: 'TOPUP',
      amount: '1',
      price: '10',
      paid: '10',
    },
    commissionToken,
    201,
  );
  const resolvedCommissionSale = await request(
    'POST',
    `sales/${commissionSale.id}/resolve`,
    {
      status: 'SUCCESS',
      providerReference: key('Commission provider test'),
    },
    admin,
  );
  const saleReversalBefore = await prisma.journal.count();
  await request('POST', `sales/${commissionSale.id}/reverse`, { reason: 'No verified provider reversal' }, admin, 400);
  const saleReversalRequest = await request('POST', `sales/${commissionSale.id}/reverse`, { reason: 'Provider case reviewed out of band', providerReference: resolvedCommissionSale.providerReference, evidenceReference: 'qa-provider-case', evidenceDigest: 'c'.repeat(64) }, admin, 202);
  assert.equal(saleReversalRequest.status, 'PENDING');
  assert.equal(await prisma.journal.count(), saleReversalBefore);
  await request('POST', `approvals/${saleReversalRequest.id}/approve`, { reason: 'Independent evidence review' }, managerToken);
  assert.equal(await prisma.journal.count(), saleReversalBefore);
  assert.equal((await prisma.saleReversalVerification.findUnique({ where: { saleId: commissionSale.id } })).evidenceDigest, 'c'.repeat(64));
  assert.equal((await prisma.sale.findUnique({ where: { id: commissionSale.id } })).status, 'SUCCESS');
  const accruals = await request('GET', 'commission-accruals', null, admin);
  const snapshots = accruals.rows.filter(
    (row) => row.saleId === commissionSale.id,
  );
  assert.deepEqual(snapshots.map((row) => row.amount).sort(), [
    '10',
    '20',
    '30',
  ]);
  assert.equal(
    (await request('GET', 'commission-accruals', null, otherAgencyToken)).total,
    1,
  );
  const commissionPayout = await request(
    'POST',
    'finance',
    {
      kind: 'COMMISSION_PAYOUT',
      currency: 'AFN',
      amount: '0.20',
      reference: key('Commission payout'),
      partyId: agencyB.id,
      note: 'Synthetic QA payout',
    },
    admin,
    201,
  );
  const commissionAccrualCountBeforePayoutReversal =
    await prisma.commissionAccrual.count({
      where: { saleId: commissionSale.id },
    });
  const commissionPayoutReversal = await request(
    'POST',
    `finance/${commissionPayout.id}/reverse`,
    { reason: 'QA preserve commission accruals' },
    admin,
    202,
  );
  const payableBeforeCommissionReversal = await balance(
    prisma,
    'COMMISSION_PAYABLE',
    'AFN',
    agencyB.id,
  );
  await request(
    'POST',
    `approvals/${commissionPayoutReversal.id}/approve`,
    { reason: 'Restore commission payable' },
    managerToken,
  );
  assert.equal(
    await balance(prisma, 'COMMISSION_PAYABLE', 'AFN', agencyB.id),
    payableBeforeCommissionReversal - BigInt(commissionPayout.amount),
  );
  assert.equal(
    await prisma.commissionAccrual.count({
      where: { saleId: commissionSale.id },
    }),
    commissionAccrualCountBeforePayoutReversal,
  );
  assert.equal(
    (
      await prisma.financeOperation.findUnique({
        where: { id: commissionPayout.id },
      })
    ).reference,
    commissionPayout.reference,
  );
  await request(
    'POST',
    'finance',
    {
      kind: 'COMMISSION_PAYOUT',
      currency: 'AFN',
      amount: '1',
      reference: key('Excess commission payout'),
      partyId: agencyB.id,
      note: 'Must reject',
    },
    admin,
    400,
  );
  await request(
    'PUT',
    'commission-policy',
    {
      enabled: false,
      basis: 'SALE_PRICE',
      rounding: 'HALF_UP',
      reason: 'Synthetic QA policy complete',
      password: qaPassword,
    },
    admin,
  );
  const installmentSale = await request(
    'POST',
    'sales',
    {
      reference: key('Installment sale'),
      customerId: customerB.id,
      stockId: stockB.id,
      destination: '0700000009',
      kind: 'TOPUP',
      amount: '1',
      price: '10',
      paid: '0',
    },
    admin,
    201,
  );
  await request(
    'POST',
    `sales/${installmentSale.id}/resolve`,
    {
      status: 'SUCCESS',
      providerReference: key('Installment provider test'),
    },
    admin,
  );
  const customerAdvance = await request(
    'POST',
    'finance',
    {
      kind: 'CUSTOMER_ADVANCE',
      currency: 'AFN',
      amount: '5',
      reference: key('Customer advance allocation'),
      partyId: customerB.id,
      note: 'Synthetic QA advance',
    },
    admin,
    201,
  );
  // This synthetic advance deliberately starts unassigned. The agency must not
  // receive an incomplete balance until the fixture's known ownership is
  // independently reconciled through the real attribution workflow.
  await request('GET', `statements/customers/${customerB.id}`, null, otherAgencyToken, 409);
  const advanceJournal = await prisma.journal.findUniqueOrThrow({ where: { reference: `FIN:${customerAdvance.reference}` } });
  const advanceAttribution = await request('POST', `legacy-ledger-reconciliation/${advanceJournal.id}/request`, {
    classification: 'AGENCY', branchId: branchB.id, agencyId: agencyB.id,
    evidenceReference: key('Verified synthetic advance register'), reason: 'Reconcile known QA fixture ownership',
  }, admin, 202);
  await request('POST', `approvals/${advanceAttribution.id}/approve`, { reason: 'Independently verify synthetic fixture' }, managerToken);
  await request(
    'POST',
    'allocations',
    {
      invoiceType: 'SALE',
      invoiceId: installmentSale.id,
      method: 'ADVANCE',
      sourceAdvanceId: customerAdvance.id,
      amount: '3',
      reference: key('Advance installment'),
    },
    admin,
    201,
  );
  await request(
    'POST',
    'allocations',
    {
      invoiceType: 'SALE',
      invoiceId: installmentSale.id,
      method: 'CASH',
      amount: '2',
      reference: key('Cash installment'),
    },
    admin,
    201,
  );
  await request(
    'POST',
    'allocations',
    {
      invoiceType: 'SALE',
      invoiceId: installmentSale.id,
      method: 'CASH',
      amount: '6',
      reference: key('Overpayment'),
    },
    admin,
    409,
  );
  const allocatedAdvanceReversal = await request(
    'POST',
    `finance/${customerAdvance.id}/reverse`,
    { reason: 'Allocated source' },
    admin,
    202,
  );
  await request(
    'POST',
    `approvals/${allocatedAdvanceReversal.id}/approve`,
    { reason: 'Allocation must be corrected first' },
    managerToken,
    409,
  );
  await request(
    'POST',
    `approvals/${allocatedAdvanceReversal.id}/reject`,
    { reason: 'Close allocated advance request' },
    managerToken,
  );
  const statementAfterAllocation = await request(
    'GET',
    `statements/customers/${customerB.id}`,
    null,
    admin,
  );
  assert.equal(statementAfterAllocation.receivable, '500');
  assert.equal(statementAfterAllocation.advance, '200');
  assert.equal(statementAfterAllocation.allocations.length, 2);
  const purchaseB = (
    await request(
      'GET',
      `purchases?q=${encodeURIComponent(key('Purchase B'))}`,
      null,
      admin,
    )
  ).rows[0];
  const supplierAdvance = await request(
    'POST',
    'finance',
    {
      kind: 'SUPPLIER_ADVANCE',
      currency: 'AFN',
      amount: '100',
      reference: key('Supplier advance allocation'),
      partyId: supplier.id,
      note: 'Synthetic QA supplier advance',
    },
    admin,
    201,
  );
  // The synthetic advance was deliberately posted without a scope; record
  // its known fixture ownership through the same independent review as legacy data.
  const supplierAdvanceJournal = await prisma.journal.findUniqueOrThrow({ where: { reference: `FIN:${supplierAdvance.reference}` } });
  const supplierAdvanceAttribution = await request('POST', `legacy-ledger-reconciliation/${supplierAdvanceJournal.id}/request`, {
    classification: 'AGENCY', branchId: branchB.id, agencyId: agencyB.id,
    reason: 'Classify known synthetic supplier advance owner', evidenceReference: 'QA supplier advance fixture',
  }, admin, 202);
  await request('POST', `approvals/${supplierAdvanceAttribution.id}/approve`, { reason: 'Verified synthetic fixture ownership' }, managerToken);
  await request(
    'POST',
    'allocations',
    {
      invoiceType: 'PURCHASE',
      invoiceId: purchaseB.id,
      method: 'ADVANCE',
      sourceAdvanceId: supplierAdvance.id,
      amount: '50',
      reference: key('Supplier advance applied'),
    },
    admin,
    201,
  );
  const allocationOptions = await request(
    'GET',
    'allocations/options',
    null,
    admin,
  );
  assert.equal(
    allocationOptions.invoices.find((row) => row.id === installmentSale.id)
      .remaining,
    '500',
  );
  assert.equal(
    allocationOptions.advances.find((row) => row.id === customerAdvance.id)
      .remaining,
    '200',
  );
  await request(
    'POST',
    'finance',
    {
      kind: 'CAPITAL',
      currency: 'USD',
      amount: '20',
      reference: key('USD capital'),
      note: 'Synthetic FX funding',
    },
    admin,
    201,
  );
  const accountBalance = (rows, currency, account) =>
    BigInt(
      rows.find((row) => row.currency === currency && row.account === account)
        .balance,
    );
  await request(
    'PUT',
    'approval-policy',
    {
      kind: 'FX_AFN',
      currency: 'AFN',
      enabled: true,
      threshold: null,
      approverRoles: ['MANAGER'],
      reason: 'Synthetic FX AFN policy',
      password: qaPassword,
    },
    admin,
  );
  await request(
    'PUT',
    'approval-policy',
    {
      kind: 'FX_USD',
      currency: 'USD',
      enabled: true,
      threshold: null,
      approverRoles: ['MANAGER'],
      reason: 'Synthetic FX USD policy',
      password: qaPassword,
    },
    admin,
  );
  const fxReference = key('FX approval exchange');
  const fxBefore = await request('GET', 'balances?pageSize=100', null, admin);
  const fxPending = await request(
    'POST',
    'fx',
    {
      reference: fxReference,
      fromCurrency: 'USD',
      toCurrency: 'AFN',
      fromAmount: '10',
      toAmount: '700',
      note: 'Synthetic test snapshot',
    },
    admin,
    202,
  );
  assert.equal(fxPending.status, 'PENDING');
  const fxWaiting = await request('GET', 'balances?pageSize=100', null, admin);
  assert.equal(
    accountBalance(fxWaiting.rows, 'USD', 'CASH'),
    accountBalance(fxBefore.rows, 'USD', 'CASH'),
  );
  await request(
    'POST',
    `approvals/${fxPending.id}/approve`,
    { reason: 'self' },
    admin,
    403,
  );
  await request(
    'POST',
    `approvals/${fxPending.id}/approve`,
    { reason: 'unauthorized' },
    otherAgencyToken,
    403,
  );
  const fxDecisions = await Promise.all(
    [1, 2].map(() =>
      globalThis.fetch(`${base}/approvals/${fxPending.id}/approve`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${managerToken}`,
        },
        body: JSON.stringify({ reason: 'Concurrent FX' }),
      }),
    ),
  );
  assert.deepEqual(fxDecisions.map((x) => x.status).sort(), [200, 409]);
  const fxAfter = await request('GET', 'balances?pageSize=100', null, admin);
  assert.equal(
    accountBalance(fxAfter.rows, 'USD', 'CASH') -
      accountBalance(fxBefore.rows, 'USD', 'CASH'),
    -1000n,
  );
  assert.equal(
    accountBalance(fxAfter.rows, 'AFN', 'CASH') -
      accountBalance(fxBefore.rows, 'AFN', 'CASH'),
    70000n,
  );
  assert.equal(
    accountBalance(fxAfter.rows, 'USD', 'FX_CLEARING') -
      accountBalance(fxBefore.rows, 'USD', 'FX_CLEARING'),
    1000n,
  );
  assert.equal(
    accountBalance(fxAfter.rows, 'AFN', 'FX_CLEARING') -
      accountBalance(fxBefore.rows, 'AFN', 'FX_CLEARING'),
    -70000n,
  );
  const fxSaved = (await request('GET', 'fx', null, admin)).rows.find(
    (x) => x.reference === fxReference,
  );
  assert.equal(fxSaved.rateNumerator, '70000');
  assert.equal(fxSaved.rateDenominator, '1000');
  const fxReject = await request(
    'POST',
    'fx',
    {
      reference: key('Rejected FX'),
      fromCurrency: 'USD',
      toCurrency: 'AFN',
      fromAmount: '1',
      toAmount: '70',
      note: 'reject',
    },
    admin,
    202,
  );
  await request(
    'POST',
    `approvals/${fxReject.id}/reject`,
    { reason: 'reject' },
    managerToken,
  );
  const fxCancel = await request(
    'POST',
    'fx',
    {
      reference: key('Cancelled FX'),
      fromCurrency: 'AFN',
      toCurrency: 'USD',
      fromAmount: '70',
      toAmount: '1',
      note: 'cancel',
    },
    admin,
    202,
  );
  await request(
    'POST',
    `approvals/${fxCancel.id}/cancel`,
    { reason: 'cancel' },
    admin,
  );
  const fxShort = await request(
    'POST',
    'fx',
    {
      reference: key('Insufficient approved FX'),
      fromCurrency: 'USD',
      toCurrency: 'AFN',
      fromAmount: '999999999',
      toAmount: '70000000000',
      note: 'short',
    },
    admin,
    202,
  );
  await request(
    'POST',
    'finance',
    {
      kind: 'DRAW',
      currency: 'USD',
      amount: '15',
      reference: key('Consume USD before FX approval'),
      note: 'Synthetic cash use',
    },
    admin,
    201,
  );
  await request(
    'POST',
    `approvals/${fxShort.id}/approve`,
    { reason: 'insufficient cash' },
    managerToken,
    400,
  );
  await request(
    'POST',
    `approvals/${fxShort.id}/cancel`,
    { reason: 'cleanup' },
    admin,
  );
  await request(
    'PUT',
    'approval-policy',
    {
      kind: 'FX_AFN',
      currency: 'AFN',
      enabled: false,
      threshold: null,
      approverRoles: ['MANAGER'],
      reason: 'done',
      password: qaPassword,
    },
    admin,
  );
  await request(
    'PUT',
    'approval-policy',
    {
      kind: 'FX_USD',
      currency: 'USD',
      enabled: false,
      threshold: null,
      approverRoles: ['MANAGER'],
      reason: 'done',
      password: qaPassword,
    },
    admin,
  );
  const reversalStockA = await request(
    'POST',
    'stocks',
    {
      code: key('Reversal stock A'),
      simId: simB.id,
      branchId: branchB.id,
      agencyId: agencyB.id,
    },
    admin,
    201,
  );
  const reversalStockB = await request(
    'POST',
    'stocks',
    {
      code: key('Reversal stock B'),
      simId: simB.id,
      branchId: branchB.id,
      agencyId: agencyB.id,
    },
    admin,
    201,
  );
  await configureReversalPolicy('PURCHASE');
  await configureReversalPolicy('TRANSFER');
  const reversalSupplier = await request(
    'POST',
    'suppliers',
    {
      name: key('Reversal supplier'),
      phone: '0700999000',
    },
    admin,
    201,
  );
  await request(
    'POST',
    'finance',
    {
      kind: 'CAPITAL',
      currency: 'AFN',
      amount: '1000',
      reference: key('Purchase reversal scoped funding'),
      note: 'Fund synthetic cash purchase reversal fixtures',
      branchId: branchB.id,
      agencyId: agencyB.id,
    },
    admin,
    201,
  );
  const reversiblePurchase = await request(
    'POST',
    'purchases',
    {
      reference: key('Reversible purchase'),
      supplierId: reversalSupplier.id,
      stockId: reversalStockA.id,
      amount: '2',
      cost: '20',
      paid: '5',
    },
    admin,
    201,
  );
  await request(
    'POST',
    `purchases/${reversiblePurchase.id}/reverse`,
    { reason: 'Synthetic compensation test' },
    otherAgencyToken,
    403,
  );
  const reversibleTransfer = await request(
    'POST',
    'transfers',
    {
      reference: key('Reversible transfer'),
      sourceId: reversalStockA.id,
      destinationId: reversalStockB.id,
      amount: '1',
    },
    admin,
    201,
  );
  const purchaseReversalPending = await request(
    'POST',
    `purchases/${reversiblePurchase.id}/reverse`,
    { reason: 'Inventory moved' },
    admin,
    202,
  );
  const stockBeforePendingReversal = await prisma.stock.findUnique({
    where: { id: reversalStockB.id },
  });
  await request(
    'POST',
    `approvals/${purchaseReversalPending.id}/approve`,
    { reason: 'Inventory moved since purchase' },
    managerToken,
    409,
  );
  await request(
    'POST',
    `approvals/${purchaseReversalPending.id}/reject`,
    { reason: 'Reconcile after movement' },
    managerToken,
  );
  const transferReversalPending = await request(
    'POST',
    `transfers/${reversibleTransfer.id}/reverse`,
    { reason: 'Synthetic transfer compensation' },
    admin,
    202,
  );
  assert.deepEqual(
    await prisma.stock.findUnique({ where: { id: reversalStockB.id } }),
    stockBeforePendingReversal,
  );
  await request(
    'POST',
    `approvals/${transferReversalPending.id}/approve`,
    { reason: 'Review transfer reversal' },
    managerToken,
  );
  await request(
    'POST',
    `transfers/${reversibleTransfer.id}/reverse`,
    { reason: 'Duplicate transfer compensation' },
    admin,
    409,
  );
  await request(
    'POST',
    `approvals/${transferReversalPending.id}/approve`,
    { reason: 'Duplicate approval' },
    managerToken,
    409,
  );
  const purchaseForReversal = await request(
    'POST',
    'purchases',
    {
      reference: key('Purchase restored after transfer reversal'),
      supplierId: reversalSupplier.id,
      stockId: reversalStockA.id,
      amount: '1',
      cost: '10',
      paid: '10',
    },
    admin,
    201,
  );
  const purchaseReversalAfterRestore = await request(
    'POST',
    `purchases/${purchaseForReversal.id}/reverse`,
    { reason: 'Synthetic purchase compensation' },
    admin,
    202,
  );
  const stockBeforePurchaseApproval = await prisma.stock.findUnique({
    where: { id: reversalStockA.id },
  });
  await request(
    'POST',
    `approvals/${purchaseReversalAfterRestore.id}/approve`,
    { reason: 'Review purchase reversal' },
    managerToken,
  );
  const reversedPurchaseStock = await prisma.stock.findUnique({
    where: { id: reversalStockA.id },
  });
  assert.equal(
    reversedPurchaseStock.available,
    stockBeforePurchaseApproval.available - BigInt(purchaseForReversal.amount),
  );
  await request(
    'POST',
    `purchases/${purchaseForReversal.id}/reverse`,
    { reason: 'Duplicate purchase compensation' },
    admin,
    409,
  );
  const allocatedPurchaseReversal = await request(
    'POST',
    `purchases/${purchaseB.id}/reverse`,
    { reason: 'Allocated payment must block' },
    admin,
    202,
  );
  await request(
    'POST',
    `approvals/${allocatedPurchaseReversal.id}/approve`,
    { reason: 'Allocation must be corrected first' },
    managerToken,
    409,
  );
  await request(
    'POST',
    `approvals/${allocatedPurchaseReversal.id}/reject`,
    { reason: 'Close unsupported reversal' },
    managerToken,
  );
  const compensatedReconciliation = await request(
    'GET',
    'reconciliation',
    null,
    admin,
  );
  assert.equal(compensatedReconciliation.total, 0);
  assert.equal(
    compensatedReconciliation.inventoryValue,
    compensatedReconciliation.ledgerValue,
  );
  const historicalJournal = await prisma.journal.create({
    data: {
      reference: key('Period historical journal'),
      kind: 'CAPITAL',
      currency: 'AFN',
      actorId: login.user.id,
      createdAt: new Date('2020-01-10T00:00:00Z'),
      lines: {
        create: [
          { account: 'CASH', debit: 100n },
          { account: 'CAPITAL', credit: 100n },
        ],
      },
    },
  });
  const period = await request(
    'POST',
    'periods/close',
    {
      startsAt: '2020-01-01',
      endsAt: '2020-02-01',
      reason: 'Synthetic closed-period QA',
    },
    admin,
    201,
  );
  assert.equal(period.snapshot.journalCount, 1);
  await assert.rejects(
    prisma.journalLine.create({
      data: {
        journalId: historicalJournal.id,
        account: 'CASH',
        debit: 1n,
      },
    }),
  );
  assert.equal(
    (await request('GET', 'periods', null, admin)).rows[0].id,
    period.id,
  );
  await request(
    'POST',
    'periods/close',
    {
      startsAt: '2020-01-15',
      endsAt: '2020-02-15',
      reason: 'Overlap',
    },
    admin,
    409,
  );
  await request(
    'POST',
    'periods/close',
    {
      startsAt: '2020-03-01',
      endsAt: '2020-04-01',
      reason: 'Unauthorized',
    },
    otherAgencyToken,
    403,
  );
  await assert.rejects(
    prisma.journal.create({
      data: {
        reference: key('Closed period backdate'),
        kind: 'CAPITAL',
        currency: 'AFN',
        actorId: login.user.id,
        createdAt: new Date('2020-01-10T00:00:00Z'),
        lines: {
          create: [
            { account: 'CASH', debit: 100n },
            { account: 'CAPITAL', credit: 100n },
          ],
        },
      },
    }),
  );
  await request(
    'PUT',
    'approval-policy',
    {
      kind: 'ALLOCATION',
      currency: 'AFN',
      enabled: true,
      threshold: null,
      approverRoles: ['MANAGER'],
      reason: 'Synthetic allocation approval',
      password: qaPassword,
    },
    admin,
  );
  const allocationApprovalRef = key('Approved allocation');
  const allocationBefore = await request(
    'GET',
    'balances?pageSize=100',
    null,
    admin,
  );
  const allocationPending = await request(
    'POST',
    'allocations',
    {
      invoiceType: 'SALE',
      invoiceId: installmentSale.id,
      method: 'CASH',
      amount: '1',
      reference: allocationApprovalRef,
    },
    admin,
    202,
  );
  assert.equal(allocationPending.status, 'PENDING');
  const allocationWaiting = await request(
    'GET',
    'balances?pageSize=100',
    null,
    admin,
  );
  assert.equal(
    accountBalance(allocationWaiting.rows, 'AFN', 'CASH'),
    accountBalance(allocationBefore.rows, 'AFN', 'CASH'),
  );
  await request(
    'POST',
    `approvals/${allocationPending.id}/approve`,
    { reason: 'self' },
    admin,
    403,
  );
  await request(
    'POST',
    `approvals/${allocationPending.id}/approve`,
    { reason: 'unauthorized' },
    otherAgencyToken,
    403,
  );
  const allocationDecisions = await Promise.all(
    [1, 2].map(() =>
      globalThis.fetch(`${base}/approvals/${allocationPending.id}/approve`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${managerToken}`,
        },
        body: JSON.stringify({ reason: 'Concurrent allocation' }),
      }),
    ),
  );
  assert.deepEqual(allocationDecisions.map((x) => x.status).sort(), [200, 409]);
  const allocationAfter = await request(
    'GET',
    'balances?pageSize=100',
    null,
    admin,
  );
  assert.equal(
    accountBalance(allocationAfter.rows, 'AFN', 'CASH') -
      accountBalance(allocationBefore.rows, 'AFN', 'CASH'),
    100n,
  );
  await request(
    'POST',
    `approvals/${allocationPending.id}/approve`,
    { reason: 'duplicate' },
    managerToken,
    409,
  );
  const rejectedAllocation = await request(
    'POST',
    'allocations',
    {
      invoiceType: 'SALE',
      invoiceId: installmentSale.id,
      method: 'CASH',
      amount: '1',
      reference: key('Rejected allocation'),
    },
    admin,
    202,
  );
  await request(
    'POST',
    `approvals/${rejectedAllocation.id}/reject`,
    { reason: 'reject' },
    managerToken,
  );
  const cancelledAllocation = await request(
    'POST',
    'allocations',
    {
      invoiceType: 'SALE',
      invoiceId: installmentSale.id,
      method: 'CASH',
      amount: '1',
      reference: key('Cancelled allocation'),
    },
    admin,
    202,
  );
  await request(
    'POST',
    `approvals/${cancelledAllocation.id}/cancel`,
    { reason: 'cancel' },
    admin,
  );
  await request(
    'PUT',
    'approval-policy',
    {
      kind: 'ALLOCATION',
      currency: 'AFN',
      enabled: false,
      threshold: null,
      approverRoles: ['MANAGER'],
      reason: 'done',
      password: qaPassword,
    },
    admin,
  );
  const factorPassword = `${tag}FactorUser!123`;
  const factorUser = await request(
    'POST',
    'users',
    {
      name: key('Factor user'),
      email: `factor-${tag}@qa.test`,
      password: factorPassword,
      role: 'AUDITOR',
    },
    admin,
    201,
  );
  const factorToken = (
    await request(
      'POST',
      'login',
      {
        email: factorUser.email,
        password: factorPassword,
      },
      null,
    )
  ).token;
  const enrolled = await request(
    'POST',
    'me/2fa/enroll',
    { password: factorPassword },
    factorToken,
  );
  assert(enrolled.uri.startsWith('otpauth://totp/'));
  assert(!enrolled.uri.includes(factorPassword));
  const seed = decodeBase32(enrolled.secret);
  const confirmationStep = Math.floor(Date.now() / 30000);
  const confirmation = await request(
    'POST',
    'me/2fa/confirm',
    {
      code: totpCode(seed, confirmationStep),
    },
    factorToken,
  );
  assert.equal(confirmation.recoveryCodes.length, 10);
  assert.equal(
    (await request('GET', 'me/2fa', null, factorToken)).recoveryCodesRemaining,
    10,
  );
  const sessionsBeforeChallenge = await prisma.session.count({
    where: { userId: factorUser.id },
  });
  await request(
    'POST',
    'login',
    { email: factorUser.email, password: `${factorPassword}-wrong` },
    null,
    401,
  );
  const loginChallenge = await request(
    'POST',
    'login',
    { email: factorUser.email, password: factorPassword },
    null,
    202,
  );
  assert.equal(loginChallenge.twoFactorRequired, true);
  assert.equal(loginChallenge.token, undefined);
  assert.equal(
    await prisma.session.count({ where: { userId: factorUser.id } }),
    sessionsBeforeChallenge,
    'valid password alone must not create a session for a 2FA user',
  );
  const recentSteps = new Set([
    totpCode(seed, Math.floor(Date.now() / 30000) + 1),
    totpCode(seed, Math.floor(Date.now() / 30000)),
    totpCode(seed, Math.floor(Date.now() / 30000) - 1),
  ]);
  let invalidTotp = '000000';
  while (recentSteps.has(invalidTotp))
    invalidTotp = String((Number(invalidTotp) + 1) % 1_000_000).padStart(6, '0');
  await request(
    'POST',
    'login/verify-2fa',
    { challenge: loginChallenge.challenge, factor: invalidTotp },
    null,
    401,
  );
  const recovered = await request(
    'POST',
    'login/verify-2fa',
    { challenge: loginChallenge.challenge, factor: confirmation.recoveryCodes[0] },
    null,
  );
  assert(recovered.token, 'a valid recovery code should finish the challenge');
  const replayChallenge = await request(
    'POST',
    'login',
    { email: factorUser.email, password: factorPassword },
    null,
    202,
  );
  await request(
    'POST',
    'login/verify-2fa',
    { challenge: replayChallenge.challenge, factor: confirmation.recoveryCodes[0] },
    null,
    401,
  );
  const recoveredAgain = await request(
    'POST',
    'login/verify-2fa',
    { challenge: replayChallenge.challenge, factor: confirmation.recoveryCodes[1] },
    null,
  );
  assert(recoveredAgain.token, 'a fresh recovery code should finish a fresh challenge');
  while (Math.floor(Date.now() / 30000) <= confirmationStep)
    await sleep(50);
  const authenticatorChallenge = await request(
    'POST',
    'login',
    { email: factorUser.email, password: factorPassword },
    null,
    202,
  );
  const authenticatorLogin = await request(
    'POST',
    'login/verify-2fa',
    {
      challenge: authenticatorChallenge.challenge,
      factor: totpCode(seed, Math.floor(Date.now() / 30000)),
    },
    null,
  );
  assert(authenticatorLogin.token, 'a valid TOTP code should finish the challenge');
  const loginBrowser = await chromium.launch({
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: true,
    args: ['--no-first-run', '--disable-extensions'],
  });
  try {
    const loginPage = await loginBrowser.newPage();
    await loginPage.goto(`${webBase}/`);
    await loginPage.getByRole('heading', { name: 'M2U & Top-Up' }).waitFor();
    await loginPage.getByText('Afghan Power', { exact: true }).waitFor();
    assert.equal(await loginPage.locator('input[name="factor"]').count(), 0);
    await loginPage.locator('input[name="email"]').fill(factorUser.email);
    await loginPage.locator('input[name="password"]').fill(factorPassword);
    await loginPage.getByRole('button', { name: 'Sign in' }).click();
    const loginFactor = loginPage.locator('input[name="factor"]');
    await loginFactor.waitFor();
    await loginPage.getByRole('button', { name: 'Back to sign in' }).click();
    await loginFactor.waitFor({ state: 'detached' });
    await loginPage.locator('input[name="email"]').fill(factorUser.email);
    await loginPage.locator('input[name="password"]').fill(factorPassword);
    await loginPage.getByRole('button', { name: 'Sign in' }).click();
    await loginFactor.waitFor();
    await loginFactor.fill('NOT-A-VALID-CODE');
    await loginPage.getByRole('button', { name: 'Verify' }).click();
    await loginPage.getByRole('alert').waitFor();
    await loginFactor.fill(confirmation.recoveryCodes[2]);
    await loginPage.getByRole('button', { name: 'Verify' }).click();
    await loginPage.locator('.hero').waitFor();
    assert.equal(await loginPage.locator('.hero').count(), 1);
  } finally {
    await loginBrowser.close();
  }
  console.log('Two-factor login browser flow passed: hidden initial field, back, invalid code, recovery code.');
  const recoveredToken = authenticatorLogin.token;
  await request(
    'POST',
    'me/password',
    {
      currentPassword: factorPassword,
      password: `${tag}NewFactorPass!123`,
    },
    recoveredToken,
    401,
  );
  await request(
    'POST',
    'me/password',
    {
      currentPassword: factorPassword,
      password: `${tag}NewFactorPass!123`,
      factor: confirmation.recoveryCodes[3],
    },
    recoveredToken,
  );
  await request('GET', 'me', null, factorToken, 401);
  await request(
    'POST',
    'me/2fa/disable',
    {
      password: `${tag}NewFactorPass!123`,
      factor: confirmation.recoveryCodes[4],
    },
    recoveredToken,
  );
  assert.equal(
    (await request('GET', 'me/2fa', null, recoveredToken)).enabled,
    false,
  );
  await request(
    'POST',
    'login',
    {
      email: factorUser.email,
      password: `${tag}NewFactorPass!123`,
    },
    null,
  );
  const uiPendingExpense = await request(
    'POST',
    'finance',
    {
      kind: 'EXPENSE',
      currency: 'AFN',
      amount: '1',
      reference: key('UI pending reversal'),
      note: 'QA',
    },
    admin,
    201,
  );
  const uiPendingReversal = await request(
    'POST',
    `finance/${uiPendingExpense.id}/reverse`,
    { reason: 'Verify pending reversal UI' },
    admin,
    202,
  );
  const uiApprovedExpense = await request(
    'POST',
    'finance',
    {
      kind: 'EXPENSE',
      currency: 'AFN',
      amount: '1',
      reference: key('UI approved reversal'),
      note: 'QA',
    },
    admin,
    201,
  );
  const uiApprovedReversal = await request(
    'POST',
    `finance/${uiApprovedExpense.id}/reverse`,
    { reason: 'Verify reversal history' },
    admin,
    202,
  );
  await request(
    'POST',
    `approvals/${uiApprovedReversal.id}/approve`,
    { reason: 'Approve reversal history fixture' },
    managerToken,
  );
  // Validate and exercise secure PWA shell, no API caching, and every CRUD action in the actual UI.
  const browser = await chromium.launch({
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: true,
    args: ['--no-first-run', '--disable-extensions'],
  });
  const context = await browser.newContext({
    viewport: { width: 1920, height: 1080 },
    acceptDownloads: true,
    serviceWorkers: 'allow',
  });
  const page = await context.newPage();
  await context.tracing.start({
    screenshots: true,
    snapshots: true,
    sources: true,
  });
  const failures = [];
  const diagnostic = [];
  const apiTimings = [];
  page.on('console', (message) =>
    diagnostic.push(`console ${message.type()} ${message.text()}`),
  );
  page.on('request', (request) => {
    if (request.url().includes('/api/v1/'))
      diagnostic.push(
        `request ${request.method()} ${new URL(request.url()).pathname}`,
      );
  });
  page.on('response', (response) => {
    if (response.url().includes('/api/v1/'))
      diagnostic.push(
        `response ${response.status()} ${response.request().method()} ${new URL(response.url()).pathname}`,
      );
  });
  page.on('requestfinished', (request) => {
    if (!request.url().includes('/api/v1/')) return;
    const timing = request.timing();
    if (timing.responseEnd > 0 && timing.startTime >= 0) {
      apiTimings.push({
        method: request.method(),
        path: new URL(request.url()).pathname,
        durationMs: timing.responseEnd,
      });
    }
  });
  page.on('pageerror', (e) => failures.push(e.message));
  page.on('requestfailed', (r) => failures.push(`${r.method()} ${r.url()}`));
  try {
    await page.goto(`${webBase}/`);
    await page.locator('input[name="email"]').fill(qaEmail);
    await page.locator('input[name="password"]').fill(qaPassword);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await page.locator('.hero').waitFor();
    const ensureBrowserAdmin = async () => {
      if (await page.locator('input[name="email"]').count()) {
        await page.locator('input[name="email"]').fill(qaEmail);
        await page.locator('input[name="password"]').fill(qaPassword);
        await page.getByRole('button', { name: 'Sign in' }).click();
      }
      await page.locator('.hero').waitFor();
    };
    await page.locator('.language-trigger').click();
    await page.locator('.language-option', { hasText: 'English' }).click();
    const settingsNav = page.locator('aside nav button[title="System Settings"]');
    const settingsStartedAt = Date.now();
    const settingsApiStartIndex = apiTimings.length;
    await settingsNav.click();
    const settingsCategories = page.getByRole('navigation', { name: 'Settings categories' });
    assert.equal(await settingsCategories.getByRole('button').count(), 10);
    await page.getByLabel('Company name').waitFor();
    const settingsInitialLoadMs = Date.now() - settingsStartedAt;
    const settingsInitialApiTimings = apiTimings.slice(settingsApiStartIndex);
    const waitForSettingsSave = () => page.waitForResponse((response) =>
      response.request().method() === 'PATCH' && response.url().endsWith('/api/v1/system-settings'));
    await page.getByLabel('Company name').fill('Isolated Browser Company');
    page.once('dialog', async (dialog) => { assert.match(dialog.message(), /unsaved changes/i); await dialog.dismiss(); });
    await settingsCategories.getByRole('button', { name: 'Localization' }).click();
    assert.equal(await page.locator('#system-settings-heading').innerText(), 'General Settings');
    await page.getByRole('button', { name: 'Reset', exact: true }).click();
    assert.equal(await page.getByLabel('Company name').inputValue(), 'Afghan Power');
    await page.locator('input[type="email"]').fill('invalid-email');
    assert.equal(await page.locator('input[type="email"]').evaluate((input) => input.validity.typeMismatch), true);
    await page.getByRole('button', { name: 'Reset', exact: true }).click();
    const browserLogo = await sharp({
      create: { width: 8, height: 8, channels: 4, background: { r: 35, g: 95, b: 210, alpha: 1 } },
    }).png().toBuffer();
    await page.locator('input[type="file"]').setInputFiles({
      name: 'qa-logo.png',
      mimeType: 'image/png',
      buffer: browserLogo,
    });
    await page.locator('.system-settings-preview img').waitFor();
    await page.getByLabel('Company name').fill('Isolated Browser Company');
    const generalSave = waitForSettingsSave();
    await page.getByRole('button', { name: 'Save Changes' }).click();
    assert.equal((await generalSave).status(), 200);
    await page.reload();
    await ensureBrowserAdmin();
    await settingsNav.click();
    assert.equal(await page.getByLabel('Company name').inputValue(), 'Isolated Browser Company');
    await page.locator('.system-settings-preview img').waitFor();
    await page.getByRole('button', { name: 'Sign out' }).click();
    await page.locator('input[name="email"]').fill(qaEmail);
    await page.locator('input[name="password"]').fill(qaPassword);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await page.locator('.hero').waitFor();
    await settingsNav.click();
    assert.equal(await page.getByLabel('Company name').inputValue(), 'Isolated Browser Company');
    const logoRemovalSave = waitForSettingsSave();
    await page.getByRole('button', { name: 'Remove logo' }).click();
    await page.getByRole('button', { name: 'Save Changes' }).click();
    assert.equal((await logoRemovalSave).status(), 200);
    await settingsCategories.getByRole('button', { name: 'Localization' }).click();
    await page.getByLabel('Default language').selectOption('fa-AF');
    const localizationSave = waitForSettingsSave();
    await page.getByRole('button', { name: 'Save Changes' }).click();
    assert.equal((await localizationSave).status(), 200);
    await page.reload();
    await ensureBrowserAdmin();
    await settingsNav.click();
    await settingsCategories.getByRole('button', { name: 'Localization' }).click();
    assert.equal(await page.getByLabel('Default language').inputValue(), 'fa-AF');
    await settingsCategories.getByRole('button', { name: 'Currency Settings' }).click();
    await page.getByLabel('Preferred display currency').selectOption('USD');
    const currencySave = waitForSettingsSave();
    await page.getByRole('button', { name: 'Save Changes' }).click();
    assert.equal((await currencySave).status(), 200);
    await settingsCategories.getByRole('button', { name: 'Security Settings' }).click();
    await page.getByLabel('Minimum password length').fill('13');
    await page.getByLabel('Current password').fill(qaPassword);
    const securitySave = waitForSettingsSave();
    await page.getByRole('button', { name: 'Save Changes' }).click();
    assert.equal((await securitySave).status(), 200);
    await settingsCategories.getByRole('button', { name: 'Registration Settings' }).click();
    await page.getByLabel('Public registration').selectOption('false');
    await page.getByLabel('Current password').fill(qaPassword);
    const registrationSave = waitForSettingsSave();
    await page.getByRole('button', { name: 'Save Changes' }).click();
    assert.equal((await registrationSave).status(), 200);
    await settingsCategories.getByRole('button', { name: 'Notification Settings' }).click();
    await page.getByRole('heading', { name: 'Notification preferences' }).waitFor();
    await page.getByLabel('Low stock alerts').uncheck();
    const notificationSave = page.waitForResponse((response) =>
      response.request().method() === 'PUT' && response.url().endsWith('/api/v1/notification-preferences'));
    await page.getByRole('button', { name: 'Save Changes' }).click();
    assert.equal((await notificationSave).status(), 200);
    await settingsCategories.getByRole('button', { name: 'Appearance' }).click();
    const themeSelect = page.locator('.system-settings-content select').first();
    for (const theme of ['light', 'dark', 'system']) await themeSelect.selectOption(theme);
    await settingsCategories.getByRole('button', { name: 'System Information' }).click();
    await page.getByText('1.0.0', { exact: true }).waitFor();
    await settingsCategories.getByRole('button', { name: 'Approval Settings' }).click();
    await page.getByRole('button', { name: 'Approval Settings', exact: true }).last().click();
    await page.locator('h1').getByText('Approval Settings').waitFor();
    await settingsNav.click();
    await page.getByRole('button', { name: 'Backup Settings' }).click();
    await page.locator('#system-settings-content').getByRole('button', { name: 'Database backups' }).click();
    await page.locator('h1').getByText('Database backups').waitFor();
    for (const [index, code, direction] of [[1, 'ps-AF', 'rtl'], [2, 'fa-AF', 'rtl'], [0, 'en', 'ltr']]) {
      await page.locator('.language-trigger').click();
      await page.locator('.language-option').nth(index).click();
      assert.equal(await page.locator('html').getAttribute('lang'), code);
      assert.equal(await page.locator('html').getAttribute('dir'), direction);
    }
    for (const viewport of [{ width: 1366, height: 768 }, { width: 768, height: 1024 }, { width: 390, height: 844 }]) {
      await page.setViewportSize(viewport);
      const dimensions = await page.evaluate(() => ({ width: globalThis.document.documentElement.clientWidth, scroll: globalThis.document.documentElement.scrollWidth }));
      assert(dimensions.scroll <= dimensions.width + 1, `Settings page horizontal overflow at ${viewport.width}`);
    }
    await page.setViewportSize({ width: 1920, height: 1080 });
    const apiRestarted = new Promise((resolve) => api.once('exit', resolve));
    api.kill();
    await apiRestarted;
    api = spawn(process.execPath, ['backend/src/server.js'], { cwd: root, env: qaEnv, stdio: 'ignore' });
    let restarted = false;
    for (let attempt = 0; attempt < 80; attempt++) {
      try { if ((await globalThis.fetch(`${apiBase}/health`)).ok) { restarted = true; break; } } catch { /* wait for restart */ }
      if (api.exitCode !== null) throw new Error('Isolated API exited during restart verification');
      await sleep(100);
    }
    assert(restarted, 'API did not restart');
    await page.reload();
    await ensureBrowserAdmin();
    await settingsNav.click();
    assert.equal(await page.getByLabel('Company name').inputValue(), 'Isolated Browser Company');
    const auditClient = new Client({ connectionString: qaUrl.toString() });
    await auditClient.connect();
    assert((await auditClient.query('SELECT 1 FROM "AuditLog" WHERE action = $1 AND reference LIKE $2', ['UPDATE_SYSTEM_SETTINGS', '%companyName%'])).rowCount > 0);
    const settingsQueryPlan = (await auditClient.query('EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) SELECT * FROM "SystemSettings" WHERE id = 1')).rows[0]['QUERY PLAN'][0].Plan;
    const browserMemory = await page.evaluate(() => ({
      usedHeapBytes: globalThis.performance.memory?.usedJSHeapSize ?? null,
      totalHeapBytes: globalThis.performance.memory?.totalJSHeapSize ?? null,
      apiResourceCount: globalThis.performance.getEntriesByType('resource').filter((entry) => entry.name.includes('/api/v1/')).length,
    }));
    const settingsApiTimings = apiTimings.filter((entry) => entry.path.endsWith('/system-settings'));
    console.log(`Performance sample: Settings initial load ${settingsInitialLoadMs} ms; initial Settings API requests ${settingsInitialApiTimings.map((entry) => `${entry.method} ${entry.path} ${entry.durationMs.toFixed(2)} ms`).join(', ') || 'none'}; System Settings API samples ${settingsApiTimings.map((entry) => `${entry.method} ${entry.durationMs.toFixed(2)} ms`).join(', ') || 'none'}; DB singleton query actual ${settingsQueryPlan['Actual Total Time']} ms (${settingsQueryPlan['Shared Hit Blocks']} shared hits, ${settingsQueryPlan['Shared Read Blocks']} reads); browser API resource entries ${browserMemory.apiResourceCount}; JS heap ${browserMemory.usedHeapBytes ?? 'unavailable'} / ${browserMemory.totalHeapBytes ?? 'unavailable'} bytes.`);
    await auditClient.end();
    await page.locator('aside nav button[title="Dashboard"]').click();
    if (process.env.QA_REVERSAL_FOCUS === '1') {
      await page.locator('aside nav button[title="Cash & Balances"]').click();
      await page
        .locator('.table-search input')
        .fill(uiPendingExpense.reference);
      await page
        .locator('tbody tr')
        .filter({ hasText: uiPendingExpense.reference })
        .getByText('Submitted for approval; no money moved yet')
        .waitFor();
      await page.locator('aside nav button[title="Approvals"]').click();
      const approvalsWorkspace = page.locator('.approval-workspace');
      await approvalsWorkspace
        .getByText(uiPendingReversal.reference, { exact: true })
        .waitFor();
      await approvalsWorkspace.locator('button[aria-label="Cancel"]').click();
      await page.locator('aside nav button[title="Approval Settings"]').click();
      const approvalPolicyType = page.getByLabel('Policy type', { exact: true });
      await approvalPolicyType.selectOption('REVERSAL_PURCHASE');
      const reversalCurrency = page.getByLabel('Currency', { exact: true });
      await reversalCurrency
        .locator('option[value="AFN"]')
        .waitFor({ state: 'attached' });
      assert.equal(
        await reversalCurrency.locator('option[value="USD"]').count(),
        0,
      );
      await approvalPolicyType.selectOption('REVERSAL_EXPENSE');
      await reversalCurrency
        .locator('option[value="USD"]')
        .waitFor({ state: 'attached' });
      assert.equal(
        await reversalCurrency.locator('option[value="USD"]').count(),
        1,
      );
      await page
        .getByText('Independent approval is required for every request.', { exact: false })
        .waitFor();
      await page.locator('aside nav button[title="Approvals"]').click();
      await approvalsWorkspace.getByText(uiPendingReversal.reference, { exact: true }).waitFor();
      const pendingReversalCard = approvalsWorkspace
        .locator('.panel')
        .filter({ hasText: uiPendingReversal.reference });
      await pendingReversalCard
        .locator('input[name="reason"]')
        .fill('Withdraw from focused browser QA');
      await pendingReversalCard
        .getByRole('button', { name: 'Withdraw request' })
        .click();
      await pendingReversalCard.waitFor({ state: 'detached' });
      await approvalsWorkspace
        .locator('label')
        .filter({ hasText: 'Status filter' })
        .locator('select')
        .selectOption('CANCELLED');
      const cancelledReversalCard = approvalsWorkspace
        .locator('.panel')
        .filter({ hasText: uiPendingReversal.reference });
      await cancelledReversalCard
        .locator('p')
        .filter({
          hasText: `Original transaction: ${uiPendingExpense.reference}`,
        })
        .waitFor();
      await approvalsWorkspace.locator('button[aria-label="Cancel"]').click();
      await approvalsWorkspace.waitFor({ state: 'detached' });
      // Purchase cash must belong to the stock's organizational scope. This
      // isolated fixture verifies both a funded purchase and a cross-scope
      // cash rejection without touching the developer's active database.
      const purchaseCashBranch = await request(
        'POST',
        'branches',
        { name: key('Purchase cash branch'), code: key('PCB') },
        admin,
        201,
      );
      const purchaseCashAgency = await request(
        'POST',
        'agencies',
        { name: key('Purchase cash agency'), code: key('PCA'), branchId: purchaseCashBranch.id },
        admin,
        201,
      );
      const purchaseCashSim = await request(
        'POST',
        'sims',
        { number: `93${Date.now()}9`, networkId: net.id },
        admin,
        201,
      );
      const purchaseCashStock = await request(
        'POST',
        'stocks',
        {
          code: key('Purchase cash stock'),
          simId: purchaseCashSim.id,
          branchId: purchaseCashBranch.id,
          agencyId: purchaseCashAgency.id,
        },
        admin,
        201,
      );
      await request(
        'POST',
        'finance',
        {
          kind: 'CAPITAL',
          currency: 'AFN',
          amount: '20000',
          reference: key('Purchase scope capital'),
          note: 'Isolated scoped purchase test funding',
          branchId: purchaseCashBranch.id,
          agencyId: purchaseCashAgency.id,
        },
        admin,
        201,
      );
      const scopedPurchaseReference = key('Scoped purchase 9500 paid');
      const scopedPurchase = await request(
        'POST',
        'purchases',
        {
          reference: scopedPurchaseReference,
          supplierId: supplier.id,
          stockId: purchaseCashStock.id,
          amount: '10000',
          cost: '9500',
          paid: '9500',
        },
        admin,
        201,
      );
      assert.equal(scopedPurchase.cost, '950000');
      assert.equal(scopedPurchase.paid, '950000');
      const scopedPurchaseJournal = await prisma.journal.findUniqueOrThrow({
        where: { reference: `PURCHASE:${scopedPurchaseReference}` },
        include: { lines: true },
      });
      assert.equal(scopedPurchaseJournal.branchId, purchaseCashBranch.id);
      assert.equal(scopedPurchaseJournal.agencyId, purchaseCashAgency.id);
      assert.equal(
        scopedPurchaseJournal.lines.reduce((sum, line) => sum + line.debit - line.credit, 0n),
        0n,
      );
      const secondPurchaseBranch = await request(
        'POST',
        'branches',
        { name: key('Unfunded purchase branch'), code: key('UPB') },
        admin,
        201,
      );
      const secondPurchaseAgency = await request(
        'POST',
        'agencies',
        { name: key('Unfunded purchase agency'), code: key('UPA'), branchId: secondPurchaseBranch.id },
        admin,
        201,
      );
      const secondPurchaseSim = await request(
        'POST',
        'sims',
        { number: `93${Date.now()}8`, networkId: net.id },
        admin,
        201,
      );
      const secondPurchaseStock = await request(
        'POST',
        'stocks',
        {
          code: key('Unfunded purchase stock'),
          simId: secondPurchaseSim.id,
          branchId: secondPurchaseBranch.id,
          agencyId: secondPurchaseAgency.id,
        },
        admin,
        201,
      );
      const rejectedPurchaseReference = key('Cross-scope cash purchase');
      const rejectedPurchase = await request(
        'POST',
        'purchases',
        {
          reference: rejectedPurchaseReference,
          supplierId: supplier.id,
          stockId: secondPurchaseStock.id,
          amount: '10000',
          cost: '9500',
          paid: '9500',
        },
        admin,
        409,
      );
      assert.equal(
        rejectedPurchase.error,
        'Insufficient attributed cash in the selected organization',
      );
      assert.equal(
        await prisma.purchase.count({ where: { reference: rejectedPurchaseReference } }),
        0,
      );
      assert.equal(
        await prisma.journal.count({ where: { reference: `PURCHASE:${rejectedPurchaseReference}` } }),
        0,
      );
      console.log(
        'PASS: isolated purchase uses only its own branch/agency cash; paid 9,500 AFN posts balanced, while cross-scope cash is rejected without records.',
      );
      assert.deepEqual(failures, []);
      console.log(
        `PASS: focused reversal pending status, approval policy display, and requester cancellation. QA database: ${qaName}.`,
      );
    } else {
      const fixtures = [];
      const mk = async (module, body, search, updated) => {
        const record = await request('POST', module, body, admin, 201);
        fixtures.push({ module, record, search, updated });
      };
      await mk(
        'branches',
        { name: key('UI branch'), code: key('UIB') },
        key('UI branch'),
        key('UI branch edited'),
      );
      const uiBranch = fixtures[0].record;
      const branchDeleteDeniedUser = await request('POST', 'users', {
        name: key('Branch delete denied'),
        email: `branch-delete-denied-${tag}@qa.test`,
        password: `${tag}DeleteDenied!1`,
        role: 'SALES',
      }, admin, 201);
      const branchDeleteDeniedToken = await tokenFor(
        branchDeleteDeniedUser.email,
        `${tag}DeleteDenied!1`,
      );
      await request('DELETE', `branches/${uiBranch.id}`, null, branchDeleteDeniedToken, 403);
      const uiNet = await request(
        'POST',
        'networks',
        { name: key('UI network'), code: key('UIN'), lowStock: '0' },
        admin,
        201,
      );
      fixtures.push({
        module: 'networks',
        record: uiNet,
        search: uiNet.name,
        updated: key('UI network edited'),
      });
      await mk(
        'sims',
        { number: `93${Date.now()}3`, networkId: net.id },
        `93${Date.now()}`,
        null,
      );
      fixtures[fixtures.length - 1].search =
        fixtures[fixtures.length - 1].record.number;
      fixtures[fixtures.length - 1].updated =
        `${fixtures[fixtures.length - 1].record.number}8`;
      await mk(
        'packages',
        {
          name: key('UI package'),
          networkId: net.id,
          price: '12',
          validity: '1 day',
          dataAllowance: '1 GB',
        },
        key('UI package'),
        key('UI package edited'),
      );
      await mk(
        'suppliers',
        { name: key('UI supplier'), phone: '0700000011' },
        key('UI supplier'),
        key('UI supplier edited'),
      );
      await mk(
        'customers',
        {
          name: key('UI customer'),
          phone: '0700000012',
          creditLimit: '100',
          branchId: branchB.id,
        },
        key('UI customer'),
        key('UI customer edited'),
      );
      await mk(
        'agencies',
        { name: key('UI agency'), code: key('UIA'), branchId: branchB.id },
        key('UI agency'),
        key('UI agency edited'),
      );
      const uiSim = await request(
        'POST',
        'sims',
        { number: `93${Date.now()}4`, networkId: net.id },
        admin,
        201,
      );
      const uiStock = await request(
        'POST',
        'stocks',
        { code: key('UI stock'), simId: uiSim.id, branchId: branchB.id },
        admin,
        201,
      );
      fixtures.push({
        module: 'stocks',
        record: uiStock,
        search: uiStock.code,
        updated: key('UI stock edited'),
      });
      await mk(
        'employees',
        { name: key('UI employee'), phone: '0700000013', salary: '50' },
        key('UI employee'),
        key('UI employee edited'),
      );
      const uiUser = await request(
        'POST',
        'users',
        {
          name: key('UI user'),
          email: `ui-${tag}@qa.test`,
          password: `${tag}UiUserPassword!`,
          role: 'MANAGER',
        },
        admin,
        201,
      );
      fixtures.push({
        module: 'users',
        record: uiUser,
        search: uiUser.name,
        updated: key('UI user edited'),
      });
      let assignedToken = null;
      const labels = {
        branches: 'Branches',
        networks: 'Networks',
        sims: 'SIM cards',
        packages: 'Packages',
        suppliers: 'Suppliers',
        customers: 'Customers',
        agencies: 'Agencies',
        stocks: 'Inventory',
        employees: 'Employees',
        users: 'Users',
      };
      for (const f of fixtures) {
        await page
          .locator(`aside nav button[title="${labels[f.module]}"]`)
          .click();
        await page.locator('.records-panel').waitFor();
        const search = page.locator('.table-search input');
        await search.fill(f.search);
        const row = page
          .locator('tbody tr')
          .filter({ hasText: f.search })
          .first();
        await row.waitFor();
        await row.locator('.action-view').click();
        if (f.module === 'agencies') await expectRowClass(row, 'selected-row');
        else {
          await page.locator('.dialog').waitFor();
          await page.locator('.dialog button[aria-label="Cancel"]').click();
        }
        await row.locator('.action-edit').click();
        await page.locator('.dialog form').waitFor();
        await page.locator('.dialog form input').first().fill(f.updated);
        if (f.module === 'users') {
          await page
            .locator('.dialog form select')
            .nth(0)
            .selectOption('BRANCH_MANAGER');
          await page
            .locator('.dialog form select')
            .nth(1)
            .selectOption(branchB.id);
        }
        await page.getByRole('button', { name: 'Save', exact: true }).click();
        await page.locator('.dialog').waitFor({ state: 'detached' });
        if (f.module === 'users') {
          const assigned = await request(
            'GET',
            `users/${f.record.id}`,
            null,
            admin,
          );
          assert.equal(assigned.role, 'BRANCH_MANAGER');
          assert.equal(assigned.branchId, branchB.id);
          assignedToken = await tokenFor(
            f.record.email,
            `${tag}UiUserPassword!`,
          );
          const assignedStocks = (
            await request('GET', 'stocks', null, assignedToken)
          ).rows;
          assert(assignedStocks.some((x) => x.id === stockB.id));
          assert(assignedStocks.every((x) => x.branchId === branchB.id));
          assert(!assignedStocks.some((x) => x.id === stockA.id));
        }
        await search.fill(f.updated);
        const changed = page
          .locator('tbody tr')
          .filter({ hasText: f.updated })
          .first();
        await changed.waitFor();
        await page.waitForLoadState('networkidle');
        if (f.module === 'employees') {
          await changed.locator('.action-delete').click();
          const confirmation = page.locator('dialog.confirmation-dialog');
          await confirmation.waitFor({ state: 'visible' });
          await confirmation
            .getByRole('button', { name: 'Cancel', exact: true })
            .click();
          continue;
        }
        await changed.locator('.action-delete').click();
        const deletionResponse = page.waitForResponse((response) =>
          response.request().method() === 'DELETE' &&
          response.url().endsWith(`/api/v1/${f.module}/${f.record.id}`));
        await page
          .locator('dialog.confirmation-dialog')
          .getByRole('button', { name: 'Delete', exact: true })
          .click();
        const deleted = await deletionResponse;
        assert.equal(deleted.status(), 200, `DELETE ${f.module}/${f.record.id}`);
        if (f.module === 'branches') assert.equal((await deleted.json()).archived, false);
        await page.locator('dialog.confirmation-dialog').waitFor({
          state: 'hidden',
        });
        if (f.module === 'users') {
          await changed.getByText('Inactive', { exact: true }).waitFor();
          await request('GET', 'me', null, assignedToken, 401);
        } else
          await page.getByText('No records', { exact: true }).first().waitFor();
      }
      const archivedRows = [
        ['Branches', branchA.name],
        ['Networks', archiveNetwork.name],
        ['SIM cards', archiveSim.number],
        ['Suppliers', supplier.name],
        ['Customers', customerA.name],
        ['Agencies', agencyA.name],
        ['Inventory', stockA.code],
        ['Employees', historyEmployee.name],
      ];
      for (const [module, label] of archivedRows) {
        await page.locator(`aside nav button[title="${module}"]`).click();
        await page.locator('.table-search input').fill(label);
        const row = page.locator('tbody tr').filter({ hasText: label }).first();
        await row.getByText('Inactive', { exact: true }).waitFor();
        const restoreResponse = page.waitForResponse(
          (response) =>
            response.request().method() === 'PUT' &&
            response.url().includes('/api/v1/') &&
            response.status() === 200,
        );
        await row.getByRole('button', { name: 'Restore' }).click();
        await restoreResponse;
        try {
          await row
            .getByText('Active', { exact: true })
            .waitFor({ timeout: 6000 });
        } catch (error) {
          const alerts = await page.locator('[role="alert"]').allTextContents();
          const invalid = await page
            .locator('.dialog :invalid')
            .evaluateAll((nodes) =>
              nodes.map((node) => [
                node.parentElement.textContent,
                node.value,
                node.validationMessage,
              ]),
            );
          throw new Error(
            `Restore ${module} failed. Alerts: ${JSON.stringify(alerts)} Invalid: ${JSON.stringify(invalid)}`,
            { cause: error },
          );
        }
        await page.waitForFunction(() =>
          [...globalThis.document.querySelectorAll('button')]
            .filter((button) => button.textContent.trim() === 'Excel')
            .some((button) => !button.disabled),
        );
        if (module === 'Networks') {
          await page.evaluate(() => {
            globalThis.__qaWorkbook = null;
            const original = globalThis.HTMLAnchorElement.prototype.click;
            globalThis.HTMLAnchorElement.prototype.click = function () {
              if (this.download === 'networks.xlsx') {
                globalThis.__qaWorkbook = globalThis
                  .fetch(this.href)
                  .then(async (response) => ({
                    name: this.download,
                    bytes: Array.from(
                      new Uint8Array(await response.arrayBuffer()).slice(0, 4),
                    ),
                  }));
                return;
              }
              return original.call(this);
            };
          });
          await page
            .getByRole('button', { name: 'Excel', exact: true })
            .click();
          try {
            await page.waitForFunction(
              () => Boolean(globalThis.__qaWorkbook),
              undefined,
              { timeout: 6000 },
            );
          } catch (error) {
            throw new Error(
              `Network XLSX export did not start. Alerts: ${JSON.stringify(await page.locator('[role="alert"]').allTextContents())}`,
              { cause: error },
            );
          }
          const workbook = await page.evaluate(() => globalThis.__qaWorkbook);
          assert.equal(workbook.name, 'networks.xlsx');
          assert.deepEqual(workbook.bytes, [80, 75, 3, 4]);
        }
        await row.getByRole('button', { name: 'Delete', exact: true }).click();
        const confirmation = page.getByRole('dialog', {
          name: 'Delete this record?',
        });
        await confirmation.waitFor({ state: 'visible' });
        const archiveResponse = page.waitForResponse(
          (response) =>
            response.request().method() === 'DELETE' &&
            response.url().includes('/api/v1/') &&
            response.status() === 200,
        );
        await confirmation
          .getByRole('button', { name: 'Delete', exact: true })
          .click();
        await archiveResponse;
        try {
          await page
            .locator('dialog.confirmation-dialog')
            .waitFor({ state: 'hidden', timeout: 6000 });
        } catch (error) {
          throw new Error(
            `Re-archive ${module} confirmation remained open. Alerts: ${JSON.stringify(await page.locator('[role="alert"]').allTextContents())}`,
            { cause: error },
          );
        }
        try {
          await row
            .getByText('Inactive', { exact: true })
            .waitFor({ timeout: 6000 });
        } catch (error) {
          throw new Error(
            `Re-archive ${module} failed. Alerts: ${JSON.stringify(await page.locator('[role="alert"]').allTextContents())} Rows: ${JSON.stringify(await page.locator('tbody tr').allTextContents())}`,
            { cause: error },
          );
        }
      }
      const readOnlyPages = [
        'Purchases',
        'Sales',
        'Transfers',
        'Movements',
        'Cash & Balances',
        'Journal Entries',
        'Trial balance',
        'Reports',
        'Audit Logs',
      ];
      for (const module of readOnlyPages) {
        await page.locator(`aside nav button[title="${module}"]`).click();
        await page.locator('.records-panel tbody .action-view').first().click();
        await page.locator('.detail-grid').waitFor();
        await page.locator('.dialog button[aria-label="Cancel"]').click();
        assert.equal(
          await page.locator('.action-edit,.action-delete').count(),
          0,
        );
      }
      await page.locator('aside nav button[title="Cash & Balances"]').click();
      await page.getByRole('button', { name: 'Allocate payment' }).click();
      const allocationDialog = page.getByRole('dialog', {
        name: 'Allocate payment',
      });
      await allocationDialog
        .locator('select[name="invoiceId"]')
        .selectOption(installmentSale.id);
      await allocationDialog.locator('input[name="amount"]').fill('1');
      await allocationDialog.getByRole('button', { name: 'Save' }).click();
      await page.waitForFunction(
        () =>
          globalThis.document.querySelector('select[name="invoiceId"]')
            ?.value === '',
      );
      await allocationDialog.locator('button[aria-label="Cancel"]').click();
      await page
        .getByRole('main')
        .getByRole('button', { name: 'Currency exchange', exact: true })
        .click();
      const fxDialog = page.getByRole('dialog', { name: 'Currency exchange' });
      await fxDialog.getByText(fxReference).waitFor();
      const browserFxReference = key('Browser FX');
      await fxDialog.locator('input[name="fromAmount"]').fill('1');
      await fxDialog.locator('input[name="toAmount"]').fill('70');
      await fxDialog
        .locator('input[name="reference"]')
        .fill(browserFxReference);
      await fxDialog
        .locator('input[name="note"]')
        .fill('Synthetic browser conversion');
      await fxDialog.getByRole('button', { name: 'Save' }).click();
      await fxDialog.getByText(browserFxReference).waitFor();
      await fxDialog.locator('button[aria-label="Cancel"]').click();
      await page
        .getByRole('main')
        .getByRole('button', { name: 'Accounting periods' })
        .click();
      const periodDialog = page.getByRole('dialog', {
        name: 'Accounting periods',
      });
      await periodDialog.getByText('Synthetic closed-period QA').waitFor();
      await periodDialog.locator('button[aria-label="Cancel"]').click();
      await page.locator('aside nav button[title="Commissions"]').click();
      const commissionWorkspace = page.locator('.commission-workspace');
      await commissionWorkspace.waitFor();
      await page.getByRole('tab', { name: 'Contracts', exact: true }).click();
      await commissionWorkspace.getByText(commissionEmployee.name, { exact: false }).waitFor();
      await page.getByRole('tab', { name: 'Settings', exact: true }).click();
      await commissionWorkspace.locator('select[name="basis"]').waitFor();
      await page.getByRole('tab', { name: 'Transactions', exact: true }).click();
      await page.locator('.content .table-search input').waitFor();
      const scopedPage = await context.newPage();
      scopedPage.on('pageerror', (error) => failures.push(error.message));
      scopedPage.on('response', (response) => {
        if (response.url().includes('/api/v1/')) diagnostic.push(`scoped response ${response.status()} ${response.request().method()} ${new URL(response.url()).pathname}`);
      });
      scopedPage.on('requestfailed', (request) => failures.push(`scoped ${request.method()} ${request.url()}`));
      await scopedPage.goto(`${webBase}/`);
      await scopedPage
        .locator('input[name="email"]')
        .fill(otherAgencyUser.email);
      await scopedPage
        .locator('input[name="password"]')
        .fill(`${tag}AgencyUser2!123`);
      const scopedLoginResponse = scopedPage.waitForResponse((response) => response.url().endsWith('/api/v1/login'));
      await scopedPage.getByRole('button', { name: 'Sign in' }).click();
      const scopedLogin = await scopedLoginResponse;
      assert.equal(scopedLogin.status(), 200, `Scoped browser login: ${await scopedLogin.text()}`);
      await scopedPage.locator('.hero').waitFor();
      await scopedPage.locator('aside nav button[title="Receivables"]').click();
      await scopedPage.getByText(customerB.name, { exact: true }).waitFor();
      assert.equal(
        await scopedPage.getByText(customerA.name, { exact: true }).count(),
        0,
      );
      await scopedPage
        .locator('tbody tr')
        .filter({ hasText: customerB.name })
        .getByRole('button', { name: 'Details' })
        .click();
      await scopedPage
        .getByRole('dialog', { name: 'Scoped statements' })
        .getByText(customerB.name)
        .waitFor();
      // Language, direction, theme, all requested responsive viewports, PWA install metadata and cache safety.
      const picker = page.locator('.language-trigger');
      for (const [idx, dir, code] of [
        [1, 'rtl', 'ps-AF'],
        [2, 'rtl', 'fa-AF'],
        [0, 'ltr', 'en'],
      ]) {
        await picker.click();
        await page.locator('.language-option').nth(idx).click();
        assert.equal(await page.locator('html').getAttribute('dir'), dir);
        assert.equal(await page.locator('html').getAttribute('lang'), code);
        await page.reload();
        assert.equal(await page.locator('html').getAttribute('lang'), code);
      }
      await page.getByRole('button', { name: 'Theme' }).click();
      assert(
        await page
          .locator('html')
          .evaluate((e) => e.classList.contains('dark')),
      );
      await page.reload();
      assert(
        await page
          .locator('html')
          .evaluate((e) => e.classList.contains('dark')),
      );
      await page.getByRole('button', { name: 'Theme' }).click();
      for (const viewport of [
        { width: 1920, height: 1080 },
        { width: 1366, height: 768 },
        { width: 768, height: 1024 },
        { width: 390, height: 844 },
      ]) {
        await page.setViewportSize(viewport);
        await page.waitForTimeout(150);
        const dims = await page.evaluate(() => ({
          width: globalThis.document.documentElement.clientWidth,
          scroll: globalThis.document.documentElement.scrollWidth,
        }));
        assert(
          dims.scroll <= dims.width + 1,
          `Horizontal overflow at ${viewport.width}`,
        );
      }
      const apiWasCached = await page.evaluate(async (baseUrl) => {
        for (const key of await globalThis.caches.keys()) {
          const cache = await globalThis.caches.open(key);
          if (await cache.match(`${baseUrl}/dashboard`)) return true;
        }
        return false;
      }, apiBase);
      assert.equal(apiWasCached, false);
      const manifest = await page.evaluate(async () => {
        const link = globalThis.document.querySelector('link[rel="manifest"]');
        const response = await globalThis.fetch(link.href);
        return response.json();
      });
      assert.equal(manifest.display, 'standalone');
      assert(manifest.icons.some((i) => i.purpose.includes('maskable')));
      await page.setViewportSize({ width: 1366, height: 768 });
      await page.reload();
      await page.waitForFunction(() =>
        Boolean(globalThis.navigator.serviceWorker.controller),
      );
      const sw = await page.evaluate(
        () => globalThis.navigator.serviceWorker.controller?.scriptURL,
      );
      assert(sw?.endsWith('/sw.js'));
      const cdp = await context.newCDPSession(page);
      const install = await cdp.send('Page.getInstallabilityErrors');
      assert.deepEqual(
        install.installabilityErrors.filter(
          (error) => error.errorId !== 'in-incognito',
        ),
        [],
      );
      await context.setOffline(true);
      await page.goto(`${webBase}/?offline-test=${randomUUID()}`, {
        waitUntil: 'domcontentloaded',
      });
      await page.getByText(/offline/i).waitFor();
      await context.setOffline(false);
      await page.waitForFunction(async (baseUrl) => {
        try { return (await globalThis.fetch(`${baseUrl}/health`, { cache: 'no-store' })).ok; }
        catch { return false; }
      }, apiBase);
      const factorPage = await context.newPage();
      factorPage.on('pageerror', (error) => failures.push(error.message));
      await factorPage.goto(`${webBase}/`);
      assert.equal(await factorPage.locator('input[name="factor"]').count(), 0);
      await factorPage.locator('input[name="email"]').fill(factorUser.email);
      await factorPage
        .locator('input[name="password"]')
        .fill(`${tag}NewFactorPass!123`);
      await factorPage.getByRole('button', { name: 'Sign in' }).click();
      await factorPage.locator('.hero').waitFor();
      await factorPage.getByRole('button', { name: 'My profile' }).click();
      await factorPage
        .getByRole('button', { name: 'Two-factor security' })
        .click();
      const factorDialog = factorPage.getByRole('dialog', {
        name: 'Two-factor security',
      });
      await factorDialog
        .locator('input[name="password"]')
        .fill(`${tag}NewFactorPass!123`);
      await factorDialog
        .getByRole('button', { name: 'Set up authenticator' })
        .click();
      const shownSecret = await factorDialog.locator('code').innerText();
      await factorDialog
        .locator('input[name="code"]')
        .fill(
          totpCode(decodeBase32(shownSecret), Math.floor(Date.now() / 30000)),
        );
      await factorDialog.getByRole('button', { name: 'Confirm setup' }).click();
      const shownRecoveryCode = (await factorDialog.locator('pre').innerText())
        .trim()
        .split(/\s+/)[0];
      await factorDialog.locator('button[aria-label="Cancel"]').click();
      await factorPage.getByRole('button', { name: 'Sign out' }).click();
      await factorPage.locator('input[name="email"]').fill(factorUser.email);
      await factorPage
        .locator('input[name="password"]')
        .fill(`${tag}NewFactorPass!123`);
      await factorPage.getByRole('button', { name: 'Sign in' }).click();
      const loginFactor = factorPage.locator('input[name="factor"]');
      await loginFactor.waitFor();
      await loginFactor.fill('NOT-A-VALID-CODE');
      await factorPage.getByRole('button', { name: 'Verify' }).click();
      await factorPage.getByRole('alert').waitFor();
      await loginFactor.fill(shownRecoveryCode);
      await factorPage.getByRole('button', { name: 'Verify' }).click();
      await factorPage.locator('.hero').waitFor();
      const currentDate = new Date().toISOString().slice(0, 10);
      const nextDate = new Date(
        new Date(`${currentDate}T00:00:00.000Z`).getTime() + 86400000,
      )
        .toISOString()
        .slice(0, 10);
      const closedPeriodExpense = await request(
        'POST',
        'finance',
        {
          kind: 'EXPENSE',
          currency: 'AFN',
          amount: '1',
          reference: key('Closed period reversal'),
          note: 'QA',
        },
        admin,
        201,
      );
      const closedPeriodReversal = await request(
        'POST',
        `finance/${closedPeriodExpense.id}/reverse`,
        { reason: 'Approval period revalidation' },
        admin,
        202,
      );
      await prisma.accountingPeriod.create({
        data: {
          startsAt: new Date(`${currentDate}T00:00:00.000Z`),
          endsAt: new Date(`${nextDate}T00:00:00.000Z`),
          closedById: login.user.id,
          reason: 'Synthetic current closed period',
          snapshot: {},
        },
      });
      const journalsBeforeClosedPeriodApproval = await prisma.journal.count();
      await request(
        'POST',
        `approvals/${closedPeriodReversal.id}/approve`,
        { reason: 'Must not post in closed period' },
        managerToken,
        409,
      );
      assert.equal(
        await prisma.journal.count(),
        journalsBeforeClosedPeriodApproval,
      );
      await request(
        'POST',
        `approvals/${closedPeriodReversal.id}/cancel`,
        { reason: 'Close period test request' },
        admin,
      );
      await page.goto(`${webBase}/`);
      await page.locator('input[name="email"]').fill(qaEmail);
      await page.locator('input[name="password"]').fill(qaPassword);
      const postOfflineLoginResponse = page.waitForResponse((response) => response.url().endsWith('/api/v1/login'));
      await page.getByRole('button', { name: 'Sign in' }).click();
      const postOfflineLogin = await postOfflineLoginResponse;
      assert.equal(postOfflineLogin.status(), 200, `Post-offline browser login: ${await postOfflineLogin.text()}`);
      await page.locator('.hero').waitFor();
      await page.locator('aside nav button[title="Cash & Balances"]').click();
      await page
        .locator('.table-search input')
        .fill(uiPendingExpense.reference);
      await page
        .locator('tbody tr')
        .filter({ hasText: uiPendingExpense.reference })
        .getByText('Submitted for approval; no money moved yet')
        .waitFor();
      await page.locator('aside nav button[title="Approvals"]').click();
      const approvalsWorkspace = page.locator('.approval-workspace');
      await approvalsWorkspace
        .getByText(uiPendingReversal.reference, { exact: true })
        .waitFor();
      await approvalsWorkspace.locator('button[aria-label="Cancel"]').click();
      await page.locator('aside nav button[title="Approval Settings"]').click();
      await page.getByLabel('Policy type', { exact: true }).selectOption('REVERSAL_EXPENSE');
      await page
        .getByText('Independent approval is required for every request.', { exact: false })
        .waitFor();
      await page.locator('aside nav button[title="Approvals"]').click();
      await approvalsWorkspace.getByText(uiPendingReversal.reference, { exact: true }).waitFor();
      const pendingReversalCard = approvalsWorkspace
        .locator('.panel')
        .filter({ hasText: uiPendingReversal.reference });
      await pendingReversalCard
        .locator('input[name="reason"]')
        .fill('Withdraw from browser QA');
      await pendingReversalCard
        .getByRole('button', { name: 'Withdraw request' })
        .click();
      await pendingReversalCard.waitFor({ state: 'detached' });
      await approvalsWorkspace
        .locator('label')
        .filter({ hasText: 'Status filter' })
        .locator('select')
        .selectOption('CANCELLED');
      const cancelledReversalCard = approvalsWorkspace
        .locator('.panel')
        .filter({ hasText: uiPendingReversal.reference });
      await cancelledReversalCard
        .locator('p')
        .filter({
          hasText: `Original transaction: ${uiPendingExpense.reference}`,
        })
        .waitFor();
      await cancelledReversalCard
        .getByText(`Requester: ${login.user.name}`, { exact: false })
        .waitFor();
      await approvalsWorkspace
        .locator('label')
        .filter({ hasText: 'Status filter' })
        .locator('select')
        .selectOption('APPROVED');
      const approvedReversalCard = approvalsWorkspace
        .locator('.panel')
        .filter({ hasText: uiApprovedReversal.reference });
      await approvedReversalCard
        .getByText('Reversed', { exact: true })
        .waitFor();
      await approvedReversalCard
        .locator('p')
        .filter({ hasText: `Original transaction: ${uiApprovedExpense.reference}` })
        .waitFor();
      await approvedReversalCard
        .getByText(`Approver: ${approver.name}`, { exact: false })
        .waitFor();
      await approvalsWorkspace.locator('button[aria-label="Cancel"]').click();
      await approvalsWorkspace.waitFor({ state: 'detached' });
      assert.deepEqual(failures, []);
      console.log(
        `PASS: scoped API authorization, assignment checks, 9 CRUD UI modules (view/edit/delete), employee archive/restore, 3 languages, RTL/LTR, theme persistence, four viewport widths, PWA manifest/SW/offline. QA database: ${qaName}.`,
      );
    }
  } catch (error) {
    await mkdir('qa-artifacts', { recursive: true });
    await page.screenshot({
      path: 'qa-artifacts/comprehensive-failure.png',
      fullPage: true,
    });
    await context.tracing.stop({
      path: 'qa-artifacts/comprehensive-trace.zip',
    });
    await writeFile(
      'qa-artifacts/comprehensive-log.txt',
      [...diagnostic, ...failures, String(error.stack)].join('\n'),
    );
    throw error;
  } finally {
    await browser.close();
  }
} finally {
  stop();
}
async function expectRowClass(row, cls) {
  await row.waitFor();
  assert(
    ((await row.getAttribute('class')) ?? '').includes(cls),
    `Expected row class ${cls}`,
  );
}
