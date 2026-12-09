import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { createRequire } from 'node:module';
import { fileURLToPath, URL } from 'node:url';
import { join } from 'node:path';
import { readdirSync } from 'node:fs';
import process from 'node:process';
import console from 'node:console';
import dotenv from 'dotenv';

dotenv.config({ path: fileURLToPath(new URL('../.env', import.meta.url)) });
const root = fileURLToPath(new URL('../', import.meta.url));
const require = createRequire(import.meta.url);
const { Client } = require('pg');
const sourceUrl = new URL(process.env.DATABASE_URL);
const qaName = `m2u_reversal_qa_${randomUUID().slice(0, 8)}`;
if (qaName === 'm2u_topup' || !qaName.startsWith('m2u_reversal_qa_'))
  throw new Error('Invalid isolated QA database name');
const adminUrl = new URL(sourceUrl);
adminUrl.pathname = '/postgres';
const qaUrl = new URL(sourceUrl);
qaUrl.pathname = `/${qaName}`;
const qaPassword = `${randomBytes(24).toString('hex')}Qa!`;
const qaEmail = `admin-${randomUUID().slice(0, 8)}@reversal-qa.test`;
const qaEnv = {
  ...process.env,
  DATABASE_URL: qaUrl.toString(),
  ADMIN_EMAIL: qaEmail,
  ADMIN_PASSWORD: qaPassword,
  PORT: '4011',
  FRONTEND_ORIGIN: 'http://127.0.0.1:5173',
  TOTP_ENCRYPTION_KEY: randomBytes(32).toString('hex'),
};

function run(command, args) {
  const result = spawnSync(command, args, {
    cwd: root,
    env: qaEnv,
    stdio: 'inherit',
  });
  if (result.status !== 0)
    throw new Error(`${command} failed (${result.status ?? result.error?.message})`);
}

const maintenance = new Client({ connectionString: adminUrl.toString() });
let qaDb;
let api;
try {
  await maintenance.connect();
  await maintenance.query(`CREATE DATABASE "${qaName}"`);
  await maintenance.end();
  run('cmd.exe', [
    '/d',
    '/s',
    '/c',
    'npm.cmd exec --workspace backend -- prisma migrate deploy --config prisma7.config.ts',
  ]);
  run(process.execPath, ['backend/scripts/seed.js']);

  api = spawn(process.execPath, ['backend/src/server.js'], {
    cwd: root,
    env: qaEnv,
    stdio: 'ignore',
  });
  const base = 'http://127.0.0.1:4011/api/v1';
  let ready = false;
  for (let attempt = 0; attempt < 100; attempt++) {
    try {
      const response = await globalThis.fetch(`${base}/health`);
      if (response.ok) {
        ready = true;
        break;
      }
    } catch {
      // Wait for the child API to bind the isolated QA port.
    }
    if (api.exitCode !== null) throw new Error('Isolated QA API exited during startup');
    await delay(100);
  }
  assert.equal(ready, true, 'Isolated QA API did not become healthy');

  qaDb = new Client({ connectionString: qaUrl.toString() });
  await qaDb.connect();
  const applied = await qaDb.query(
    `SELECT count(*)::int AS count FROM "_prisma_migrations" WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL`,
  );
  const migrationCount = readdirSync(join(root, 'backend/prisma/migrations'), { withFileTypes: true }).filter((entry) => entry.isDirectory()).length;
  assert.equal(applied.rows[0].count, migrationCount, 'all current migrations applied');

  async function request(method, path, body, token, expectedStatus = 200) {
    const response = await globalThis.fetch(`${base}/${path}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const text = await response.text();
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      throw new Error(`${method} ${path} returned non-JSON (${response.status})`);
    }
    assert.equal(
      response.status,
      expectedStatus,
      `${method} ${path}: ${JSON.stringify(data)}`,
    );
    assert.match(response.headers.get('cache-control') ?? '', /\bno-store\b/i);
    return data;
  }

  const login = await request(
    'POST',
    'login',
    { email: qaEmail, password: qaPassword },
    null,
  );
  const admin = login.token;
  const tag = randomUUID().slice(0, 8);
  const network = await request('POST', 'networks', { name: `Sale reversal ${tag}`, code: `SR-${tag}` }, admin, 201);
  const sim = await request('POST', 'sims', { number: `77${tag.slice(0, 8)}`, networkId: network.id }, admin, 201);
  const branch = await request('POST', 'branches', { name: `Sale reversal ${tag}`, code: `SRB-${tag}` }, admin, 201);
  const stock = await request('POST', 'stocks', { code: `SRS-${tag}`, simId: sim.id, branchId: branch.id }, admin, 201);
  const customer = await request('POST', 'customers', { name: `Sale reversal ${tag}`, phone: `070${tag.slice(0, 7)}`, creditLimit: '100' }, admin, 201);
  const managerPassword = `${tag}ManagerQa!123`;
  const manager = await request(
    'POST',
    'users',
    {
      name: 'Independent Reversal Approver',
      email: `manager-${tag}@reversal-qa.test`,
      password: managerPassword,
      role: 'MANAGER',
    },
    admin,
    201,
  );
  const accountantPassword = `${tag}AccountantQa!123`;
  const accountant = await request(
    'POST',
    'users',
    {
      name: 'Non-authorized Accountant',
      email: `accountant-${tag}@reversal-qa.test`,
      password: accountantPassword,
      role: 'ACCOUNTANT',
    },
    admin,
    201,
  );
  const [managerLogin, accountantLogin] = await Promise.all([
    request(
      'POST',
      'login',
      { email: manager.email, password: managerPassword },
      null,
    ),
    request(
      'POST',
      'login',
      { email: accountant.email, password: accountantPassword },
      null,
    ),
  ]);
  const managerToken = managerLogin.token;
  const accountantToken = accountantLogin.token;
  const supplier = await request('POST', 'suppliers', { name: `Sale reversal ${tag}`, phone: `071${tag.slice(0, 7)}` }, admin, 201);
  const makeSuccessfulSale = async () => {
    await request('POST', 'purchases', { reference: `SALE-REV-PUR-${tag}`, stockId: stock.id, supplierId: supplier.id, amount: '10', cost: '100', paid: '0' }, admin, 201);
    const sale = await request('POST', 'sales', { reference: `SALE-REV-${tag}`, customerId: customer.id, stockId: stock.id, destination: '0700000001', kind: 'TOPUP', amount: '1', price: '10', paid: '10' }, admin, 201);
    const resolvedSale = await request('POST', `sales/${sale.id}/resolve`, { status: 'SUCCESS', providerReference: `PROVIDER-${tag}` }, admin);
    return resolvedSale;
  };
  const policy = {
    kind: 'REVERSAL_EXPENSE',
    currency: 'AFN',
    enabled: true,
    threshold: null,
    approverRoles: ['MANAGER'],
    reason: 'Isolated reversal QA policy',
    password: qaPassword,
  };
  await request('PUT', 'approval-policy', policy, admin);
  const configured = await request(
    'GET',
    'approval-policy?kind=REVERSAL_EXPENSE&currency=AFN',
    null,
    admin,
  );
  assert.deepEqual(configured.approverRoles, ['MANAGER']);

  const journalCount = async () =>
    Number((await qaDb.query('SELECT count(*)::int AS count FROM "Journal"')).rows[0].count);
  const ledgerBalance = async (account, currency) =>
    BigInt(
      (
        await qaDb.query(
          `SELECT coalesce(sum(l.debit - l.credit), 0)::text AS value FROM "JournalLine" l JOIN "Journal" j ON j.id=l."journalId" WHERE l.account=$1 AND j.currency=$2`,
          [account, currency],
        )
      ).rows[0].value,
    );
  const createFinance = (kind, currency, amount, reference) =>
    request(
      'POST',
      'finance',
      { kind, currency, amount: String(amount), reference, note: 'isolated reversal test' },
      admin,
      201,
    );

  await createFinance('CAPITAL', 'AFN', '500', `SALE-REV-CAP-${tag}`);
  const createReversal = (operation, reason = 'Isolated test reversal') =>
    request(
      'POST',
      `finance/${operation.id}/reverse`,
      { reason },
      admin,
      202,
    );

  const saleForReversal = await makeSuccessfulSale();
  const beforeSaleRequest = { journals: await journalCount(), available: (await request('GET', `stocks/${stock.id}`, null, admin)).available, reserved: (await request('GET', `stocks/${stock.id}`, null, admin)).reserved };
  await request('POST', `sales/${saleForReversal.id}/reverse`, { reason: 'Need provider review' }, admin, 400);
  const saleRequestInput = { reason: 'Customer reports top-up not received', providerReference: saleForReversal.providerReference, evidenceReference: 'provider-case-verified-out-of-band', evidenceDigest: 'a'.repeat(64) };
  const saleRequest = await request('POST', `sales/${saleForReversal.id}/reverse`, saleRequestInput, admin, 202);
  assert.equal(saleRequest.status, 'PENDING');
  assert.equal(await journalCount(), beforeSaleRequest.journals);
  const saleStockPending = await request('GET', `stocks/${stock.id}`, null, admin);
  assert.equal(saleStockPending.available, beforeSaleRequest.available);
  assert.equal(saleStockPending.reserved, beforeSaleRequest.reserved);
  await request('POST', `sales/${saleForReversal.id}/reverse`, saleRequestInput, admin, 409);
  await request('POST', `approvals/${saleRequest.id}/approve`, { reason: 'Cannot self verify' }, admin, 403);
  await request('POST', `approvals/${saleRequest.id}/approve`, { reason: 'Unauthorized role' }, accountantToken, 403);
  const beforeSaleReview = await journalCount();
  await request('POST', `approvals/${saleRequest.id}/approve`, { reason: 'Provider evidence reviewed outside system' }, managerToken, 200);
  assert.equal(await journalCount(), beforeSaleReview);
  const verification = await qaDb.query('SELECT * FROM "SaleReversalVerification" WHERE "saleId"=$1', [saleForReversal.id]);
  assert.equal(verification.rows.length, 1);
  assert.equal(verification.rows[0].evidenceDigest, 'a'.repeat(64));
  assert.notEqual(verification.rows[0].requesterId, verification.rows[0].verifierId);
  await request('POST', `sales/${saleForReversal.id}/reverse`, { ...saleRequestInput, evidenceDigest: 'b'.repeat(64) }, admin, 409);
  const saleAfterReview = await request('GET', `sales/${saleForReversal.id}`, null, admin);
  assert.equal(saleAfterReview.status, 'SUCCESS');
  const blockedExecution = await request('POST', `sales/${saleForReversal.id}/reverse`, { ...saleRequestInput, evidenceDigest: 'b'.repeat(64) }, admin, 409);
  assert.match(blockedExecution.error, /already exists/);
  assert.equal(await journalCount(), beforeSaleReview);
  assert.equal((await qaDb.query('SELECT count(*)::int AS n FROM "Movement" WHERE reference=$1', [`REV:SALE:${saleForReversal.reference}`])).rows[0].n, 0);

  await createFinance('CAPITAL', 'AFN', '1000', `REVQA-${tag}-capital-afn`);
  const expense = await createFinance(
    'EXPENSE',
    'AFN',
    '100',
    `REVQA-${tag}-expense-approve`,
  );
  const originalJournal = (
    await qaDb.query('SELECT * FROM "Journal" WHERE reference=$1', [
      `FIN:${expense.reference}`,
    ])
  ).rows[0];
  const originalLines = (
    await qaDb.query('SELECT account, "partyId", debit, credit FROM "JournalLine" WHERE "journalId"=$1 ORDER BY account', [
      originalJournal.id,
    ])
  ).rows;
  const preRequestJournals = await journalCount();
  const preRequestCash = await ledgerBalance('CASH', 'AFN');
  const pending = await createReversal(expense);
  assert.equal(pending.status, 'PENDING');
  assert.equal(await journalCount(), preRequestJournals);
  assert.equal(await ledgerBalance('CASH', 'AFN'), preRequestCash);
  await request(
    'POST',
    `approvals/${pending.id}/approve`,
    { reason: 'Cannot self approve' },
    admin,
    403,
  );
  await request(
    'POST',
    `approvals/${pending.id}/approve`,
    { reason: 'Not configured as an approver' },
    accountantToken,
    403,
  );
  const approved = await request(
    'POST',
    `approvals/${pending.id}/approve`,
    { reason: 'Independent managerial review' },
    managerToken,
  );
  assert.equal(approved.request.status, 'APPROVED');
  const reversalReference = `REV:FIN:${expense.reference}`;
  const reversalJournal = (
    await qaDb.query('SELECT * FROM "Journal" WHERE reference=$1', [reversalReference])
  ).rows[0];
  assert.ok(reversalJournal, 'approval posts the compensating journal');
  const reversalLines = (
    await qaDb.query('SELECT account, "partyId", debit, credit FROM "JournalLine" WHERE "journalId"=$1 ORDER BY account', [
      reversalJournal.id,
    ])
  ).rows;
  const amount = (rows, field) => rows.reduce((sum, row) => sum + BigInt(row[field]), 0n);
  assert.equal(amount(reversalLines, 'debit'), amount(reversalLines, 'credit'));
  assert.equal(amount(reversalLines, 'debit'), 10000n);
  assert.deepEqual(
    reversalLines.map(({ account, partyId, debit, credit }) => ({ account, partyId, debit, credit })),
    originalLines.map(({ account, partyId, debit, credit }) => ({ account, partyId, debit: credit, credit: debit })),
  );
  assert.deepEqual(
    (
      await qaDb.query('SELECT * FROM "Journal" WHERE reference=$1', [
        `FIN:${expense.reference}`,
      ])
    ).rows[0],
    originalJournal,
    'original journal remains unchanged',
  );
  await request(
    'POST',
    `approvals/${pending.id}/approve`,
    { reason: 'Duplicate approval' },
    managerToken,
    409,
  );
  await request(
    'POST',
    `finance/${expense.id}/reverse`,
    { reason: 'Duplicate reversal' },
    admin,
    409,
  );
  const history = await request(
    'GET',
    `approvals?status=APPROVED&q=${encodeURIComponent(pending.reference)}`,
    null,
    admin,
  );
  assert.equal(history.rows[0].originalTransactionReference, expense.reference);
  assert.equal(history.rows[0].reversalTransactionReference, reversalReference);
  assert.equal(history.rows[0].reversalCompleted, true);
  assert.equal(history.rows[0].requesterName, login.user.name);
  assert.equal(history.rows[0].approverName, manager.name);

  for (const decision of ['reject', 'cancel']) {
    const operation = await createFinance(
      'EXPENSE',
      'AFN',
      '10',
      `REVQA-${tag}-${decision}`,
    );
    const requestRow = await createReversal(operation);
    const beforeDecision = await journalCount();
    await request(
      'POST',
      `approvals/${requestRow.id}/${decision}`,
      { reason: `Test ${decision}` },
      decision === 'cancel' ? admin : managerToken,
    );
    assert.equal(await journalCount(), beforeDecision);
    await request(
      'POST',
      `approvals/${requestRow.id}/approve`,
      { reason: 'Terminal request' },
      managerToken,
      409,
    );
  }

  const concurrentOperation = await createFinance(
    'EXPENSE',
    'AFN',
    '5',
    `REVQA-${tag}-concurrent`,
  );
  const concurrentRequest = await createReversal(concurrentOperation);
  const decisions = await Promise.all(
    [0, 1].map(() =>
      globalThis.fetch(`${base}/approvals/${concurrentRequest.id}/approve`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${managerToken}`,
        },
        body: JSON.stringify({ reason: 'Concurrent approval test' }),
      }),
    ),
  );
  assert.deepEqual(
    decisions.map((response) => response.status).sort(),
    [200, 409],
  );
  assert.equal(
    await qaDb.query('SELECT count(*)::int AS count FROM "Journal" WHERE reference=$1', [
      `REV:FIN:${concurrentOperation.reference}`,
    ]).then((result) => result.rows[0].count),
    1,
  );

  await request(
    'PUT',
    'approval-policy',
    { ...policy, kind: 'REVERSAL_CAPITAL', currency: 'USD' },
    admin,
  );
  const usdCapital = await createFinance(
    'CAPITAL',
    'USD',
    '25',
    `REVQA-${tag}-capital-usd`,
  );
  await createFinance('DRAW', 'USD', '25', `REVQA-${tag}-draw-usd`);
  const insufficient = await createReversal(usdCapital);
  const beforeInsufficient = await journalCount();
  await request(
    'POST',
    `approvals/${insufficient.id}/approve`,
    { reason: 'Cash no longer available' },
    managerToken,
    400,
  );
  assert.equal(await journalCount(), beforeInsufficient);
  await request(
    'POST',
    `approvals/${insufficient.id}/cancel`,
    { reason: 'Close insufficient reversal request' },
    admin,
  );

  const closedPeriodExpense = await createFinance(
    'EXPENSE',
    'AFN',
    '2',
    `REVQA-${tag}-closed-period`,
  );
  const closedPeriodRequest = await createReversal(closedPeriodExpense);
  const periodId = randomUUID();
  await qaDb.query(
    `INSERT INTO "AccountingPeriod" (id, "startsAt", "endsAt", "closedById", reason, snapshot) SELECT $1, (CURRENT_TIMESTAMP AT TIME ZONE 'UTC') - interval '1 minute', (CURRENT_TIMESTAMP AT TIME ZONE 'UTC') + interval '1 day', $2, $3, $4::jsonb`,
    [periodId, login.user.id, 'Isolated reversal test period', '{}'],
  );
  const closedPeriodMatch = await qaDb.query(
    `SELECT count(*)::int AS count FROM "AccountingPeriod" WHERE "startsAt" <= (CURRENT_TIMESTAMP AT TIME ZONE 'UTC') AND "endsAt" > (CURRENT_TIMESTAMP AT TIME ZONE 'UTC')`,
  );
  assert.equal(closedPeriodMatch.rows[0].count, 1, 'test period covers current DB time');
  const beforeClosedApproval = await journalCount();
  await request(
    'POST',
    `approvals/${closedPeriodRequest.id}/approve`,
    { reason: 'Closed periods block reversal' },
    managerToken,
    409,
  );
  assert.equal(await journalCount(), beforeClosedApproval);
  await request(
    'POST',
    `approvals/${closedPeriodRequest.id}/cancel`,
    { reason: 'Close closed-period request' },
    admin,
  );

  console.log(
    `Targeted reversal approval QA passed on isolated ${qaName}: ${migrationCount} migrations; no-impact pending, approval, rejection, cancellation, authorization, no self-approval, duplicate/concurrent execution, balances, balanced compensation, original immutability, actor/reference history, insufficient cash, and closed-period protection.`,
  );
} finally {
  if (api && api.exitCode === null) api.kill();
  if (qaDb) await qaDb.end().catch(() => {});
  if (maintenance._connected) await maintenance.end().catch(() => {});
  const drop = new Client({ connectionString: adminUrl.toString() });
  try {
    await drop.connect();
    await drop.query(`DROP DATABASE IF EXISTS "${qaName}" WITH (FORCE)`);
  } finally {
    await drop.end().catch(() => {});
  }
}

