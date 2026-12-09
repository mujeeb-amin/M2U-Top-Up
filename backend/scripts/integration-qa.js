// Run only against a disposable, isolated PostgreSQL database and API process.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

if (!process.env.DATABASE_URL?.includes('m2u_qa_')) throw Error('QA database required');
const base = process.env.API_BASE_URL ?? 'http://localhost:4010/api/v1';
const email = process.env.ADMIN_EMAIL;
const password = process.env.ADMIN_PASSWORD;
if (!email || !password) throw Error('QA credentials required');

async function request(path, body, token, expected = 200) {
  const response = await fetch(`${base}/${path}`, {
    method: body ? 'POST' : 'GET',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const responseText = await response.text();
  let result;
  try { result = JSON.parse(responseText); }
  catch { throw Error(`${path}: HTTP ${response.status}, non-JSON response ${responseText.slice(0, 160)}`); }
  assert.equal(response.status, expected, `${path}: ${JSON.stringify(result)}`);
  assert.match(response.headers.get('cache-control') ?? '', /(?:^|,)\s*no-store(?:\s*,|$)/);
  return result;
}

const tag = randomUUID().slice(0, 8);
const ref = (name) => `qa-${tag}-${name}`;
const login = await request('login', { email, password }, undefined);
const token = login.token;
try {
  assert.equal((await request('me', undefined, token)).role, 'ADMIN');
  const branch = await request('branches', { name: ref('branch'), code: ref('branch') }, token, 201);
  const network = await request('networks', { name: ref('network'), code: ref('network') }, token, 201);
  const sim = await request('sims', { number: '93' + Date.now(), networkId: network.id }, token, 201);
  const stock = await request('stocks', { code: ref('stock'), simId: sim.id, branchId: branch.id }, token, 201);
  const destination = await request('stocks', { code: ref('destination'), simId: sim.id, branchId: branch.id }, token, 201);
  const supplier = await request('suppliers', { name: ref('supplier') }, token, 201);
  const customer = await request('customers', { name: ref('customer'), creditLimit: '1000' }, token, 201);
  const employee = await request('employees', { name: ref('employee'), salary: '100' }, token, 201);

  const finance = (kind, amount, suffix, partyId = '', currency = 'AFN') =>
    request('finance', { kind, amount, currency, partyId, reference: ref(suffix), note: 'Isolated QA' }, token, 201);
  await request('finance', {
    kind: 'CAPITAL',
    amount: '10000',
    currency: 'AFN',
    reference: ref('capital'),
    note: 'Isolated QA branch funding',
    branchId: branch.id,
  }, token, 201);
  await finance('CAPITAL', '200', 'usd-capital', '', 'USD');
  await request('purchases', { reference: ref('purchase'), supplierId: supplier.id, stockId: stock.id, amount: '100', cost: '1000', paid: '400' }, token, 201);

  const failed = await request('sales', { reference: ref('failed'), customerId: customer.id, stockId: stock.id, destination: '0700000000', kind: 'TOPUP', amount: '10', price: '200', paid: '0' }, token, 201);
  await request(`sales/${failed.id}/resolve`, { status: 'FAILED', providerReference: ref('provider-failed') }, token);
  const successful = await request('sales', { reference: ref('success'), customerId: customer.id, stockId: stock.id, destination: '0700000001', kind: 'TOPUP', amount: '20', price: '400', paid: '100' }, token, 201);
  await request(`sales/${successful.id}/resolve`, { status: 'SUCCESS', providerReference: ref('provider-success') }, token);
  await request('transfers', { reference: ref('transfer'), sourceId: stock.id, destinationId: destination.id, amount: '30' }, token, 201);
  await finance('SUPPLIER_PAYMENT', '200', 'supplier-payment', supplier.id);
  await finance('CUSTOMER_PAYMENT', '100', 'customer-payment', customer.id);
  await finance('EXPENSE', '50', 'expense');
  await finance('COMMISSION', '25', 'commission');
  await finance('SALARY_ACCRUAL', '80', 'salary-accrual', employee.id);
  await finance('SALARY_PAYMENT', '40', 'salary-payment', employee.id);

  const inventory = await request('stocks', undefined, token);
  const sourceRow = inventory.rows.find(row => row.id === stock.id);
  const destinationRow = inventory.rows.find(row => row.id === destination.id);
  assert.deepEqual([sourceRow.available, sourceRow.reserved, sourceRow.value], ['5000', '0', '50000']);
  assert.deepEqual([destinationRow.available, destinationRow.reserved, destinationRow.value], ['3000', '0', '30000']);
  const balances = await request('balances', undefined, token);
  const amount = (currency, account) => balances.rows.find(row => row.currency === currency && row.account === account).balance;
  assert.equal(amount('AFN', 'CASH'), '948500');
  assert.equal(amount('USD', 'CASH'), '20000');
  assert.equal(amount('AFN', 'AR'), '20000');
  assert.equal(amount('AFN', 'AP'), '-40000');
  const reports = await request('reports', undefined, token);
  assert.equal(reports.rows.find(row => row.currency === 'AFN').profit, '4500');
  const journal = await request('journals', undefined, token);
  assert.ok(journal.rows.every(row => row.lines.reduce((sum, line) => sum + BigInt(line.debit) - BigInt(line.credit), 0n) === 0n));
  await request('finance', { kind: 'EXPENSE', amount: '1', currency: 'AFN', reference: ref('expense'), note: 'Duplicate QA reference' }, token, 409);

  const pagePaths = ['dashboard', 'services', 'branches', 'networks', 'sims', 'packages', 'suppliers', 'customers', 'agencies', 'stocks', 'purchases', 'sales', 'transfers', 'movements', 'finance', 'employees', 'journals', 'balances', 'reports', 'users', 'audit'];
  for (const path of pagePaths) await request(path, undefined, token);
  const salesUser = await request('users', { name: ref('sales-user'), email: `${ref('sales')}@example.test`, password: `${tag}TestPassword123`, role: 'SALES' }, token, 201);
  const salesLogin = await request('login', { email: salesUser.email, password: `${tag}TestPassword123` }, undefined);
  await request('users', undefined, salesLogin.token, 403);
  await request('purchases', { reference: ref('forbidden') }, salesLogin.token, 403);
  await request('logout', {}, salesLogin.token);
  await request('me', undefined, salesLogin.token, 401);
  console.log(`QA integration passed: finance, inventory, 21 endpoints, role restrictions, and logout (${tag}).`);
} finally {
  await request('logout', {}, token);
  await request('me', undefined, token, 401);
}
