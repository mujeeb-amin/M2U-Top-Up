import test from 'node:test';
import assert from 'node:assert/strict';
import { canAccess, recordScope } from '../src/access.js';

const roles = ['MANAGER', 'AUDITOR', 'ACCOUNTANT', 'SALES', 'PURCHASE', 'INVENTORY', 'BRANCH_MANAGER', 'AGENCY'];

test('non-admin roles cannot manage users or backups', () => {
  for (const role of roles) {
    const user = { role, permissionsConfigured: false };
    for (const [method, path] of [['GET', '/users'], ['POST', '/users'], ['PUT', '/users/sample'], ['DELETE', '/users/sample'], ['GET', '/backups'], ['POST', '/backups'], ['POST', '/backups/sample/restore']]) {
      assert.equal(canAccess(user, method, path), false, `${role} ${method} ${path}`);
    }
  }
});

test('configured permissions cannot escalate write access beyond role', () => {
  for (const role of roles) {
    const user = { role, permissionsConfigured: true, permissions: ['users', 'backups'] };
    assert.equal(canAccess(user, 'POST', '/users'), false, role);
    assert.equal(canAccess(user, 'POST', '/backups'), false, role);
  }
});

test('branch and agency record scopes constrain financial and stock records', () => {
  const branch = { role: 'BRANCH_MANAGER', branchId: 'branch-a' };
  const agency = { role: 'AGENCY', agencyId: 'agency-a' };
  assert.deepEqual(recordScope('sales', branch), { stock: { branchId: 'branch-a' } });
  assert.deepEqual(recordScope('purchases', branch), { stock: { branchId: 'branch-a' } });
  assert.deepEqual(recordScope('customers', branch), { branchId: 'branch-a' });
  assert.deepEqual(recordScope('sales', agency), { stock: { agencyId: 'agency-a' } });
  assert.deepEqual(recordScope('customers', agency), { agencyId: 'agency-a' });
});

test('administrator-only resources cannot be granted by configured read permissions or case variants', () => {
  for (const role of roles) {
    for (const permissionsConfigured of [true, false]) {
      const user = { role, permissionsConfigured, permissions: ['users', 'backups', 'system-settings', 'registration-requests'] };
      for (const path of ['/users', '/Users/', '/USERS/sample', '/Backups', '/SYSTEM-SETTINGS', '/Registration-Requests', '/admin/legacy-assignments']) {
        for (const method of ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE'])
          assert.equal(canAccess(user, method, path), false, `${role} ${method} ${path}`);
      }
    }
  }
});
